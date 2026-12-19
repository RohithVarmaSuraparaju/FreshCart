const express = require('express');
const jwt = require('jsonwebtoken');
const { v4: uuid } = require('uuid');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { cleanString, isNonNegativeInt } = require('../validate');

const router = express.Router();

// Reviews are public to read, but we still want to flag "this is yours" when
// the request happens to carry a valid token — so auth here is optional
// rather than required.
function optionalAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (token) {
    try { req.user = jwt.verify(token, process.env.JWT_SECRET); } catch (e) { /* ignore invalid/expired token */ }
  }
  next();
}

// List reviews for a product, most recent first, plus the aggregate rating.
router.get('/products/:productId/reviews', optionalAuth, (req, res) => {
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const reviews = db.prepare(`
    SELECT r.id, r.user_id, r.rating, r.comment, r.created_at, u.name as reviewer_name
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.product_id = ?
    ORDER BY r.created_at DESC
  `).all(req.params.productId).map(r => ({ ...r, isMine: !!req.user && r.user_id === req.user.sub, user_id: undefined }));

  const agg = db.prepare('SELECT COUNT(*) as count, AVG(rating) as avg FROM reviews WHERE product_id = ?').get(req.params.productId);
  res.json({
    reviews,
    count: agg.count,
    average: agg.count ? Math.round(agg.avg * 10) / 10 : null,
  });
});

// Leave (or update) a review for a product. One review per user per product —
// submitting again replaces the previous one.
router.post('/products/:productId/reviews', requireAuth, (req, res) => {
  const product = db.prepare('SELECT id FROM products WHERE id = ?').get(req.params.productId);
  if (!product) return res.status(404).json({ error: 'Product not found' });

  const rating = req.body?.rating;
  const comment = cleanString(req.body?.comment, 1000) || '';
  if (!isNonNegativeInt(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'rating must be a whole number from 1 to 5' });
  }

  const existing = db.prepare('SELECT id FROM reviews WHERE user_id = ? AND product_id = ?').get(req.user.sub, req.params.productId);
  if (existing) {
    db.prepare('UPDATE reviews SET rating = ?, comment = ?, created_at = ? WHERE id = ?')
      .run(rating, comment, Date.now(), existing.id);
  } else {
    db.prepare('INSERT INTO reviews (id, product_id, user_id, rating, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(uuid(), req.params.productId, req.user.sub, rating, comment, Date.now());
  }
  res.status(201).json({ ok: true });
});

// Remove the signed-in user's own review.
router.delete('/products/:productId/reviews/mine', requireAuth, (req, res) => {
  const info = db.prepare('DELETE FROM reviews WHERE user_id = ? AND product_id = ?').run(req.user.sub, req.params.productId);
  if (info.changes === 0) return res.status(404).json({ error: 'No review to delete' });
  res.status(204).end();
});

module.exports = router;
