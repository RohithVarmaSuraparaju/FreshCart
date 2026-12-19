const express = require('express');
const db = require('../db');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();

// Counts as "revenue" any order that has actually been paid for or further
// along in fulfillment — cancelled/pending/failed orders don't count.
const REVENUE_STATUSES = ['paid', 'preparing', 'out_for_delivery', 'delivered'];

router.get('/', requireAuth, requireAdmin, (req, res) => {
  const placeholders = REVENUE_STATUSES.map(() => '?').join(',');

  const totals = db.prepare(`
    SELECT COUNT(*) as orderCount, COALESCE(SUM(total), 0) as revenue, COALESCE(AVG(total), 0) as avgOrderValue
    FROM orders WHERE status IN (${placeholders})
  `).get(...REVENUE_STATUSES);

  const statusBreakdown = db.prepare(`
    SELECT status, COUNT(*) as count FROM orders GROUP BY status
  `).all();

  // Revenue for each of the last 14 days (including days with no orders, shown as 0).
  const days = [];
  const dayRevenue = db.prepare(`
    SELECT date(created_at / 1000, 'unixepoch') as day, COALESCE(SUM(total), 0) as revenue, COUNT(*) as orders
    FROM orders
    WHERE status IN (${placeholders}) AND created_at >= ?
    GROUP BY day
  `).all(...REVENUE_STATUSES, Date.now() - 14 * 24 * 60 * 60 * 1000);
  const byDay = Object.fromEntries(dayRevenue.map(r => [r.day, r]));
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    days.push({ day: key, revenue: byDay[key]?.revenue || 0, orders: byDay[key]?.orders || 0 });
  }

  const topProducts = db.prepare(`
    SELECT oi.product_id, oi.name, SUM(oi.qty) as unitsSold, SUM(oi.unit_price * oi.qty) as revenue
    FROM order_items oi
    JOIN orders o ON o.id = oi.order_id
    WHERE o.status IN (${placeholders})
    GROUP BY oi.product_id
    ORDER BY unitsSold DESC
    LIMIT 10
  `).all(...REVENUE_STATUSES);

  const lowStockThreshold = 10;
  const lowStock = db.prepare('SELECT id, name, stock FROM products WHERE active = 1 AND stock <= ? ORDER BY stock ASC').all(lowStockThreshold);

  res.json({
    orderCount: totals.orderCount,
    revenue: Math.round(totals.revenue * 100) / 100,
    avgOrderValue: Math.round(totals.avgOrderValue * 100) / 100,
    statusBreakdown,
    revenueByDay: days,
    topProducts,
    lowStock,
    lowStockThreshold,
  });
});

module.exports = router;
