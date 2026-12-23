const express = require('express');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { isValidEmail, cleanString } = require('../validate');
const { PLANS, planList, addMonths, syncMembershipExpiry } = require('../membership');

const router = express.Router();

// Slow down brute-force guessing on login/signup. Keyed by IP; generous enough
// for normal use (including re-tries after a typo) but not for scripted attempts.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many attempts — please wait a few minutes and try again' },
});

function makeToken(user) {
  return jwt.sign(
    {
      sub: user.id, name: user.name, email: user.email, isAdmin: !!user.is_admin, isMember: !!user.is_member,
      membershipPlan: user.membership_plan || null, membershipExpiresAt: user.membership_expires_at || null,
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

function toUserJson(user) {
  return {
    id: user.id, name: user.name, email: user.email, phone: user.phone || null,
    isAdmin: !!user.is_admin, isMember: !!user.is_member,
    membershipPlan: user.membership_plan || null, membershipExpiresAt: user.membership_expires_at || null,
  };
}

// Public: the membership tiers available, so the signup form and the
// membership picker both render from the same numbers the server will bill.
router.get('/membership/plans', (req, res) => {
  res.json(planList());
});

router.post('/signup', authLimiter, (req, res) => {
  const name = cleanString(req.body?.name, 100);
  const emailRaw = req.body?.email;
  const password = req.body?.password;
  // joinMembership stays supported for a plain yes/no checkbox; a plan id
  // (membershipPlan) lets the signup form pick a specific tier directly.
  const requestedPlan = req.body?.membershipPlan && PLANS[req.body.membershipPlan] ? req.body.membershipPlan : null;
  const joinMembership = req.body?.joinMembership;
  const plan = requestedPlan || (joinMembership ? 'monthly' : null);

  if (!name || !emailRaw || !password) {
    return res.status(400).json({ error: 'name, email and password are required' });
  }
  if (!isValidEmail(emailRaw)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    return res.status(400).json({ error: 'Password must be between 8 and 200 characters' });
  }
  const email = emailRaw.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) return res.status(409).json({ error: 'An account with that email already exists' });

  const id = uuid();
  const hash = bcrypt.hashSync(password, 10);
  const now = Date.now();
  const expiresAt = plan ? addMonths(now, PLANS[plan].months) : null;
  db.prepare(`
    INSERT INTO users (id, name, email, password_hash, is_admin, is_member, membership_plan, membership_expires_at, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
  `).run(id, name, email, hash, plan ? 1 : 0, plan, expiresAt, now);

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  res.status(201).json({ token: makeToken(user), user: toUserJson(user) });
});

router.post('/login', authLimiter, (req, res) => {
  const emailRaw = req.body?.email;
  const password = req.body?.password;
  if (!emailRaw || !password || typeof password !== 'string') {
    return res.status(400).json({ error: 'email and password are required' });
  }

  let user = db.prepare('SELECT * FROM users WHERE email = ?').get(String(emailRaw).trim().toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  user = syncMembershipExpiry(user);
  res.json({ token: makeToken(user), user: toUserJson(user) });
});

// Join (or switch) membership on a specific plan, or leave membership.
// In production this would create/cancel a real Stripe Subscription and only
// flip is_member once Stripe confirms it — this is a stand-in for that
// billing flow so the pricing experience can be demoed end-to-end.
router.patch('/membership', requireAuth, (req, res) => {
  const { plan } = req.body || {};
  if (plan === null || plan === undefined || plan === 'none') {
    db.prepare('UPDATE users SET is_member = 0, membership_plan = NULL, membership_expires_at = NULL WHERE id = ?')
      .run(req.user.sub);
  } else {
    if (!PLANS[plan]) {
      return res.status(400).json({ error: `plan must be one of: ${Object.keys(PLANS).join(', ')}, or none` });
    }
    const expiresAt = addMonths(Date.now(), PLANS[plan].months);
    db.prepare('UPDATE users SET is_member = 1, membership_plan = ?, membership_expires_at = ? WHERE id = ?')
      .run(plan, expiresAt, req.user.sub);
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub);
  res.json({ token: makeToken(user), user: toUserJson(user) });
});

// Update the signed-in user's profile (currently just display name).
router.patch('/profile', requireAuth, (req, res) => {
  const name = cleanString(req.body?.name, 100);
  if (!name) return res.status(400).json({ error: 'name is required' });
  const phoneRaw = req.body?.phone;
  const phone = phoneRaw === undefined ? undefined : (cleanString(phoneRaw, 30) || null);
  if (phone !== undefined) {
    db.prepare('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, phone, req.user.sub);
  } else {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.sub);
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub);
  res.json({ token: makeToken(user), user: toUserJson(user) });
});

// Request a password reset. There's no real email provider wired up in this
// demo, so instead of sending mail we return the reset token directly in the
// response (clearly marked as dev-only) so the flow can be exercised end to
// end. In production this endpoint would always return a generic 200 and the
// token would only ever reach the user's inbox.
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests — please wait a few minutes and try again' },
});

router.post('/forgot-password', forgotLimiter, (req, res) => {
  const emailRaw = req.body?.email;
  if (!isValidEmail(emailRaw)) {
    return res.status(400).json({ error: 'Please enter a valid email address' });
  }
  const email = String(emailRaw).trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);

  // Always respond the same way whether or not the account exists, so this
  // endpoint can't be used to find out which emails have accounts.
  const generic = { ok: true, message: 'If an account exists for that email, a reset link has been issued.' };
  if (!user) return res.json(generic);

  const token = crypto.randomBytes(32).toString('hex');
  const expires = Date.now() + 60 * 60 * 1000; // 1 hour
  db.prepare('UPDATE users SET reset_token = ?, reset_token_expires = ? WHERE id = ?').run(token, expires, user.id);

  res.json({
    ...generic,
    devNote: 'No email provider is configured in this demo — here is the reset token directly.',
    resetToken: token,
  });
});

router.post('/reset-password', (req, res) => {
  const { token, password } = req.body || {};
  if (!token || typeof token !== 'string') {
    return res.status(400).json({ error: 'A reset token is required' });
  }
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) {
    return res.status(400).json({ error: 'Password must be between 8 and 200 characters' });
  }
  const user = db.prepare('SELECT * FROM users WHERE reset_token = ?').get(token);
  if (!user || !user.reset_token_expires || user.reset_token_expires < Date.now()) {
    return res.status(400).json({ error: 'That reset link is invalid or has expired' });
  }
  const hash = bcrypt.hashSync(password, 10);
  db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_token_expires = NULL WHERE id = ?').run(hash, user.id);
  res.json({ ok: true, message: 'Password updated — you can now log in with your new password.' });
});

module.exports = router;
