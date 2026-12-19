const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');

const router = express.Router();

// List the signed-in user's wishlist, joined with current product info.
router.get('/', requireAuth, (req, res) => {
  const rows = db.prepare(`
    SELECT w.id as wishlist_id, w.created_at as added_at, p.*
    FROM wishlist_items w
    JOIN products p ON p.id = w.product_id
    WHERE w.user_id = ?
    ORDER BY w.created_at DESC
  `).all(req.user.sub);
  res.json(rows);
});

// Add a product to the wishlist (idempotent — adding twice is a no-op).
router.post('/', requireAuth, (req, res) => {
  const { productId } = req.body || {};
  if (typeof productId !== 'string' || !productId) {
    return res.status(400).json({ error: 'productId is required' });
  }
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const existing = db.prepare('SELECT id FROM wishlist_items WHERE user_id = ? AND product_id = ?').get(req.user.sub, productId);
  if (existing) return res.status(200).json({ ok: true, alreadyAdded: true });

  db.prepare('INSERT INTO wishlist_items (id, user_id, product_id, created_at) VALUES (?, ?, ?, ?)')
    .run(uuid(), req.user.sub, productId, Date.now());
  res.status(201).json({ ok: true });
});

// Remove a product from the wishlist.
router.delete('/:productId', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM wishlist_items WHERE user_id = ? AND product_id = ?')
    .run(req.user.sub, req.params.productId);
  if (info.changes === 0) return res.status(404).json({ error: 'Not in wishlist' });
  res.status(204).end();
});

module.exports = router;
