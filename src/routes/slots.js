const express = require('express');
const db = require('../db');

const router = express.Router();

// Public: list slots that still have capacity
router.get('/', (req, res) => {
  const rows = db.prepare(`
    SELECT id, label, capacity, booked, (capacity - booked) AS remaining
    FROM delivery_slots
    WHERE active = 1 AND booked < capacity
    ORDER BY rowid
  `).all();
  res.json(rows);
});

module.exports = router;
