const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

function makeToken(user) {
  return jwt.sign(
    { sub: user.id, name: user.name, email: user.email, isAdmin: !!user.is_admin, isMember: !!user.is_member },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
}

router.post('/signup', (req, res) => {
  const { name, email, password, joinMembership } = req.body || {};
  if (!name || !email || !password) {
    return res.status(400).json({ error: 'name, email and password are required' });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters' });
  }
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email.toLowerCase());
  if (existing) return res.status(409).json({ error: 'An account with that email already exists' });

  const id = uuid();
  const hash = bcrypt.hashSync(password, 10);
  db.prepare(`
    INSERT INTO users (id, name, email, password_hash, is_admin, is_member, created_at)
    VALUES (?, ?, ?, ?, 0, ?, ?)
  `).run(id, name, email.toLowerCase(), hash, joinMembership ? 1 : 0, Date.now());

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  res.status(201).json({
    token: makeToken(user),
    user: { id: user.id, name: user.name, email: user.email, isAdmin: false, isMember: !!user.is_member },
  });
});

router.post('/login', (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: 'email and password are required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email.toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({
    token: makeToken(user),
    user: { id: user.id, name: user.name, email: user.email, isAdmin: !!user.is_admin, isMember: !!user.is_member },
  });
});

// Toggle membership on the signed-in account.
// In production this would create/cancel a real Stripe Subscription and only
// flip is_member once Stripe confirms it — this toggle is a stand-in for that
// billing flow so the pricing experience can be demoed end-to-end.
router.patch('/membership', requireAuth, (req, res) => {
  const { join } = req.body || {};
  db.prepare('UPDATE users SET is_member = ? WHERE id = ?').run(join ? 1 : 0, req.user.sub);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub);
  res.json({
    token: makeToken(user),
    user: { id: user.id, name: user.name, email: user.email, isAdmin: !!user.is_admin, isMember: !!user.is_member },
  });
});

module.exports = router;
