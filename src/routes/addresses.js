const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { cleanString } = require('../validate');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, created_at DESC').all(req.user.sub);
  res.json(rows);
});

function toFiniteNumberOrNull(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function validateAddressBody(body) {
  const label = cleanString(body?.label, 50) || 'Home';
  const line1 = cleanString(body?.line1, 150);
  const line2 = cleanString(body?.line2, 150) || null;
  const city = cleanString(body?.city, 100);
  const state = cleanString(body?.state, 50);
  const zip = cleanString(body?.zip, 20);
  const phone = cleanString(body?.phone, 30) || null;
  // Optional GPS coordinates, usually filled in by the "Use my current
  // location" button on the address form (reverse-geocoded client-side).
  const lat = body?.lat != null ? toFiniteNumberOrNull(body.lat) : null;
  const lng = body?.lng != null ? toFiniteNumberOrNull(body.lng) : null;
  if (!line1 || !city || !state || !zip) {
    return { error: 'line1, city, state and zip are required' };
  }
  return { label, line1, line2, city, state, zip, phone, lat, lng };
}

router.post('/', requireAuth, (req, res) => {
  const parsed = validateAddressBody(req.body);
  if (parsed.error) return res.status(400).json(parsed);

  const id = uuid();
  const makeDefault = !!req.body?.isDefault;
  const tx = db.transaction(() => {
    if (makeDefault) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.sub);
    }
    // First address for a user is always the default, regardless of the flag.
    const countRow = db.prepare('SELECT COUNT(*) as c FROM addresses WHERE user_id = ?').get(req.user.sub);
    const isDefault = makeDefault || countRow.c === 0 ? 1 : 0;
    db.prepare(`
      INSERT INTO addresses (id, user_id, label, line1, line2, city, state, zip, phone, is_default, created_at, lat, lng)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.user.sub, parsed.label, parsed.line1, parsed.line2, parsed.city, parsed.state, parsed.zip, parsed.phone, isDefault, Date.now(), parsed.lat, parsed.lng);
  });
  tx();
  res.status(201).json(db.prepare('SELECT * FROM addresses WHERE id = ?').get(id));
});

router.patch('/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(req.params.id, req.user.sub);
  if (!existing) return res.status(404).json({ error: 'Address not found' });

  const merged = { ...existing, ...req.body };
  const parsed = validateAddressBody(merged);
  if (parsed.error) return res.status(400).json(parsed);

  const tx = db.transaction(() => {
    if (req.body?.isDefault) {
      db.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.sub);
    }
    const isDefault = req.body?.isDefault !== undefined ? (req.body.isDefault ? 1 : 0) : existing.is_default;
    db.prepare(`
      UPDATE addresses SET label=?, line1=?, line2=?, city=?, state=?, zip=?, phone=?, is_default=?, lat=?, lng=?
      WHERE id=?
    `).run(parsed.label, parsed.line1, parsed.line2, parsed.city, parsed.state, parsed.zip, parsed.phone, isDefault, parsed.lat, parsed.lng, req.params.id);
  });
  tx();
  res.json(db.prepare('SELECT * FROM addresses WHERE id = ?').get(req.params.id));
});

router.delete('/:id', requireAuth, (req, res) => {
  const existing = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(req.params.id, req.user.sub);
  if (!existing) return res.status(404).json({ error: 'Address not found' });
  db.prepare('DELETE FROM addresses WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

module.exports = router;
