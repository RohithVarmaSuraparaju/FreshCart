const Database = require('better-sqlite3');
const path = require('path');
require('dotenv').config();

const dbFile = process.env.DATABASE_FILE || './freshcart.db';
const db = new Database(path.resolve(process.cwd(), dbFile));

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0,
  is_member INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  price REAL NOT NULL,
  list_price REAL,
  emoji TEXT NOT NULL,
  category TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS delivery_slots (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 20,
  booked INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  slot_id TEXT NOT NULL REFERENCES delivery_slots(id),
  subtotal REAL NOT NULL,
  delivery_fee REAL NOT NULL,
  total REAL NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending_payment',
  stripe_payment_intent_id TEXT,
  card_last4 TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  name TEXT NOT NULL,
  unit_price REAL NOT NULL,
  qty INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS wishlist_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, product_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL,
  comment TEXT,
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, product_id)
);

CREATE TABLE IF NOT EXISTS coupons (
  code TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  value REAL NOT NULL,
  min_order REAL NOT NULL DEFAULT 0,
  max_uses INTEGER,
  used_count INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS addresses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  label TEXT NOT NULL,
  line1 TEXT NOT NULL,
  line2 TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  zip TEXT NOT NULL,
  phone TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
`);

// Safe, idempotent migrations for databases created before membership/list-price existed.
const migrations = [
  `ALTER TABLE users ADD COLUMN is_member INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE products ADD COLUMN list_price REAL`,
  `ALTER TABLE users ADD COLUMN reset_token TEXT`,
  `ALTER TABLE users ADD COLUMN reset_token_expires INTEGER`,
  `ALTER TABLE orders ADD COLUMN coupon_code TEXT`,
  `ALTER TABLE orders ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0`,
  `ALTER TABLE orders ADD COLUMN address_id TEXT`,
  `ALTER TABLE orders ADD COLUMN estimated_delivery TEXT`,
  `ALTER TABLE orders ADD COLUMN admin_notes TEXT`,
  `ALTER TABLE orders ADD COLUMN driver_name TEXT`,
  `ALTER TABLE orders ADD COLUMN driver_phone TEXT`,
  `ALTER TABLE users ADD COLUMN membership_plan TEXT`,
  `ALTER TABLE users ADD COLUMN membership_expires_at INTEGER`,
  `ALTER TABLE users ADD COLUMN phone TEXT`,
  `ALTER TABLE addresses ADD COLUMN lat REAL`,
  `ALTER TABLE addresses ADD COLUMN lng REAL`,
];
for (const sql of migrations) {
  try { db.exec(sql); } catch (e) { /* column already exists — fine */ }
}
db.exec(`UPDATE products SET list_price = ROUND(price * 1.25, 2) WHERE list_price IS NULL`);

module.exports = db;
