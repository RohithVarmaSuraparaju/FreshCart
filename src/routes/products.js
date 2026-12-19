const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { cleanString, isPositiveNumber, isNonNegativeInt } = require('../validate');

const router = express.Router();

// Public: list active products (storefront), with aggregate rating info so the
// grid can show stars without a separate request per product.
router.get('/', (req, res) => {
  const rows = db.prepare(`
    SELECT p.*,
      (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.product_id = p.id) as rating_avg,
      (SELECT COUNT(*) FROM reviews r WHERE r.product_id = p.id) as rating_count
    FROM products p
    WHERE p.active = 1
    ORDER BY p.category, p.name
  `).all();
  res.json(rows);
});

// Admin: list every product, including inactive / out of stock
router.get('/admin', requireAuth, requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM products ORDER BY category, name').all();
  res.json(rows);
});

// Admin: create a product
router.post('/admin', requireAuth, requireAdmin, (req, res) => {
  const name = cleanString(req.body?.name, 150);
  const unit = cleanString(req.body?.unit, 50);
  const category = cleanString(req.body?.category, 50);
  const emojiRaw = cleanString(req.body?.emoji, 10);
  const { price, listPrice, stock } = req.body || {};

  if (!name || !unit || !category) {
    return res.status(400).json({ error: 'name, unit and category are required' });
  }
  if (!isPositiveNumber(price)) {
    return res.status(400).json({ error: 'price must be a positive number' });
  }
  if (listPrice !== undefined && listPrice !== null && !isPositiveNumber(listPrice)) {
    return res.status(400).json({ error: 'listPrice must be a positive number' });
  }
  if (stock !== undefined && !isNonNegativeInt(stock)) {
    return res.status(400).json({ error: 'stock must be a non-negative whole number' });
  }

  const id = uuid();
  db.prepare(`
    INSERT INTO products (id, name, unit, price, list_price, emoji, category, stock, active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `).run(id, name, unit, price, listPrice ?? Math.round(price * 1.25 * 100) / 100, emojiRaw || '🛒', category, stock || 0);
  res.status(201).json(db.prepare('SELECT * FROM products WHERE id = ?').get(id));
});

// Admin: update a product (price, stock, active flag, etc.)
router.patch('/admin/:id', requireAuth, requireAdmin, (req, res) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Product not found' });

  const body = req.body || {};
  if (body.name !== undefined && !cleanString(body.name, 150)) {
    return res.status(400).json({ error: 'name must be a non-empty string' });
  }
  if (body.unit !== undefined && !cleanString(body.unit, 50)) {
    return res.status(400).json({ error: 'unit must be a non-empty string' });
  }
  if (body.category !== undefined && !cleanString(body.category, 50)) {
    return res.status(400).json({ error: 'category must be a non-empty string' });
  }
  if (body.price !== undefined && !isPositiveNumber(body.price)) {
    return res.status(400).json({ error: 'price must be a positive number' });
  }
  if (body.listPrice !== undefined && body.listPrice !== null && !isPositiveNumber(body.listPrice)) {
    return res.status(400).json({ error: 'listPrice must be a positive number' });
  }
  if (body.stock !== undefined && !isNonNegativeInt(body.stock)) {
    return res.status(400).json({ error: 'stock must be a non-negative whole number' });
  }

  const fields = ['name', 'unit', 'price', 'list_price', 'emoji', 'category', 'stock', 'active'];
  const updates = { ...existing };
  for (const f of fields) if (body[f] !== undefined) updates[f] = body[f];
  if (body.listPrice !== undefined) updates.list_price = body.listPrice;
  if (body.name !== undefined) updates.name = cleanString(body.name, 150);
  if (body.unit !== undefined) updates.unit = cleanString(body.unit, 50);
  if (body.category !== undefined) updates.category = cleanString(body.category, 50);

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
