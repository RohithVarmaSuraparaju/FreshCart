const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { cleanString, isPositiveNumber, isNonNegativeInt } = require('../validate');

const router = express.Router();

// Shared logic: look up a coupon by code and check whether it can be applied
// to an order of the given subtotal right now. Returns { coupon, discount } or
// { error }. Exported so the orders route can reuse it at checkout time.
function resolveCoupon(code, subtotal) {
  if (!code || typeof code !== 'string') return { error: 'A coupon code is required' };
  const coupon = db.prepare('SELECT * FROM coupons WHERE code = ?').get(code.trim().toUpperCase());
  if (!coupon || !coupon.active) return { error: 'That coupon code is not valid' };
  if (coupon.expires_at && coupon.expires_at < Date.now()) return { error: 'That coupon has expired' };
  if (coupon.max_uses != null && coupon.used_count >= coupon.max_uses) {
    return { error: 'That coupon has reached its usage limit' };
  }
  if (subtotal < coupon.min_order) {
    return { error: `This coupon requires a minimum order of $${coupon.min_order.toFixed(2)}` };
  }
  const discount = coupon.kind === 'percent'
    ? Math.round(subtotal * (coupon.value / 100) * 100) / 100
    : Math.min(coupon.value, subtotal);
  return { coupon, discount };
}

// Customer: check a code against their current cart subtotal, without
// consuming a use (that happens on actual order creation).
router.post('/validate', requireAuth, (req, res) => {
  const { code, subtotal } = req.body || {};
  if (!isPositiveNumber(subtotal) && subtotal !== 0) {
    return res.status(400).json({ error: 'subtotal must be a number' });
  }
  const result = resolveCoupon(code, subtotal);
  if (result.error) return res.status(400).json({ error: result.error });
  res.json({ code: result.coupon.code, kind: result.coupon.kind, value: result.coupon.value, discount: result.discount });
});

// Admin: list all coupons.
router.get('/admin', requireAuth, requireAdmin, (req, res) => {
  res.json(db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all());
});

router.post('/admin', requireAuth, requireAdmin, (req, res) => {
  const code = cleanString(req.body?.code, 30)?.toUpperCase();
  const kind = req.body?.kind;
  const value = req.body?.value;
  const minOrder = req.body?.minOrder ?? 0;
  const maxUses = req.body?.maxUses ?? null;
  const expiresAt = req.body?.expiresAt ? new Date(req.body.expiresAt).getTime() : null;

  if (!code) return res.status(400).json({ error: 'code is required' });
  if (!['percent', 'fixed'].includes(kind)) return res.status(400).json({ error: "kind must be 'percent' or 'fixed'" });
  if (!isPositiveNumber(value) || (kind === 'percent' && value > 100)) {
    return res.status(400).json({ error: kind === 'percent' ? 'value must be between 0 and 100' : 'value must be a positive number' });
  }
  if (minOrder !== 0 && !isPositiveNumber(minOrder)) return res.status(400).json({ error: 'minOrder must be a positive number' });
  if (maxUses !== null && !isNonNegativeInt(maxUses)) return res.status(400).json({ error: 'maxUses must be a whole number' });
  if (req.body?.expiresAt && Number.isNaN(expiresAt)) return res.status(400).json({ error: 'expiresAt is not a valid date' });

  const existing = db.prepare('SELECT code FROM coupons WHERE code = ?').get(code);
  if (existing) return res.status(409).json({ error: 'A coupon with that code already exists' });

  db.prepare(`
    INSERT INTO coupons (code, kind, value, min_order, max_uses, used_count, active, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)
  `).run(code, kind, value, minOrder, maxUses, expiresAt, Date.now());
  res.status(201).json(db.prepare('SELECT * FROM coupons WHERE code = ?').get(code));
});

router.patch('/admin/:code', requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM coupons WHERE code = ?').get(req.params.code.toUpperCase());
  if (!existing) return res.status(404).json({ error: 'Coupon not found' });
  const active = req.body?.active !== undefined ? (req.body.active ? 1 : 0) : existing.active;
  db.prepare('UPDATE coupons SET active = ? WHERE code = ?').run(active, existing.code);
  res.json(db.prepare('SELECT * FROM coupons WHERE code = ?').get(existing.code));
});

router.delete('/admin/:code', requireAuth, requireAdmin, (req, res) => {
  const info = db.prepare('DELETE FROM coupons WHERE code = ?').run(req.params.code.toUpperCase());
  if (info.changes === 0) return res.status(404).json({ error: 'Coupon not found' });
  res.status(204).end();
});

module.exports = router;
module.exports.resolveCoupon = resolveCoupon;
