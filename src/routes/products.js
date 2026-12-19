const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Public: list active products (storefront)
router.get('/', (req, res) => {
  const rows = db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY category, name').all();
  res.json(rows);
});

// Admin: list every product, including inactive / out of stock
router.get('/admin', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM products ORDER BY category, name').all();
  res.json(rows);
});

// Admin: create a product
router.post('/admin', requireAuth, requireAdmin, (req, res) => {
  const { name, unit, price, listPrice, emoji, category, stock } = req.body || {};
  if (!name || !unit || price == null || !category) {
    return res.status(400).json({ error: 'name, unit, price and category are required' });
  }
  const id = uuid();
  db.prepare(`
    INSERT INTO products (id, name, unit, price, list_price, emoji, category, stock, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(id, name, unit, price, listPrice ?? Math.round(price * 1.25 * 100) / 100, emoji || '🛒', category, stock || 0);
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

// Admin: update a product (price, stock, active flag, etc.)
router.patch('/admin/:id', requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  const fields = ['name', 'unit', 'price', 'list_price', 'emoji', 'category', 'stock', 'active'];
  const updates = { ...existing };
  for (const f of fields) if (req.body[f] !== undefined) updates[f] = req.body[f];
  if (req.body.listPrice !== undefined) updates.list_price = req.body.listPrice;

  db.prepare(`
    UPDATE products SET name=?, unit=?, price=?, list_price=?, emoji=?, category=?, stock=?, active=?
    WHERE id=?
  `).run(updates.name, updates.unit, updates.price, updates.list_price, updates.emoji, updates.category, updates.stock, updates.active ? 1 : 0, req.params.id);

  res.json(db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id));
});

// Admin: delete a product
router.delete('/admin/:id', requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

module.exports = router;
