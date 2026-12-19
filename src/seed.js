const { v4: uuid } = require('uuid');
const bcrypt = require('bcryptjs');
const db = require('./db');

// [name, unit, memberPrice, listPrice, emoji, category, stock]
const PRODUCTS = [
  ['Organic Quinoa', '16 oz bag', 5.49, 6.99, '🌾', 'Pantry', 120],
  ['Organic Extra Virgin Olive Oil', '16.9 fl oz', 11.99, 15.99, '🫒', 'Pantry', 80],
  ['Raw Organic Honey', '12 oz jar', 7.49, 9.99, '🍯', 'Pantry', 70],
  ['Organic Rolled Oats', '32 oz bag', 4.29, 5.49, '🥣', 'Pantry', 110],
  ['Organic Almond Butter', '16 oz jar', 9.99, 12.99, '🥜', 'Pantry', 65],
  ['Organic Black Beans', '15 oz can (4-pack)', 6.49, 8.49, '🫘', 'Pantry', 90],
  ['Organic Coconut Oil', '14 fl oz', 8.49, 10.99, '🥥', 'Pantry', 60],
  ['Organic Marinara Sauce', '24 oz jar', 4.99, 6.49, '🍅', 'Pantry', 75],
  ['Organic Dried Mango', '8 oz bag', 6.99, 8.99, '🥭', 'Snacks', 55],
  ['Grain-Free Veggie Chips', '5 oz bag', 3.99, 5.29, '🥬', 'Snacks', 95],
  ['Organic Dark Chocolate Almonds', '10 oz bag', 8.99, 11.49, '🍫', 'Snacks', 60],
  ['Organic Popcorn (Sea Salt)', '4-pack', 5.49, 6.99, '🍿', 'Snacks', 80],
  ['Organic Trail Mix', '12 oz bag', 7.99, 9.99, '🥨', 'Snacks', 70],
  ['Grass-Fed Beef Jerky', '3 oz bag', 6.99, 8.99, '🥓', 'Snacks', 50],
  ['Organic Whey Protein Powder', '2 lb tub', 24.99, 32.99, '💪', 'Supplements', 45],
  ['Vegan Plant Protein Powder', '1.5 lb tub', 27.99, 36.99, '🌱', 'Supplements', 40],
  ['Omega-3 Fish Oil', '90 softgels', 14.99, 19.99, '🐟', 'Supplements', 65],
  ['Vitamin D3 + K2', '60 softgels', 11.99, 15.99, '☀️', 'Supplements', 70],
  ['Probiotic Complex', '30 capsules', 19.99, 25.99, '🦠', 'Supplements', 55],
  ['Magnesium Glycinate', '120 capsules', 16.99, 21.99, '💊', 'Supplements', 50],
  ['Organic Shampoo Bar', 'each', 8.99, 11.49, '🧴', 'Beauty & Home', 60],
  ['Natural Deodorant', '2.6 oz stick', 9.99, 12.99, '🧼', 'Beauty & Home', 75],
  ['Plant-Based Dish Soap', '16 fl oz', 5.49, 6.99, '🧽', 'Beauty & Home', 85],
  ['Beeswax Food Wraps', '3-pack', 14.99, 18.99, '🫙', 'Beauty & Home', 40],
  ['Organic Baby Oatmeal Cereal', '8 oz box', 4.99, 6.49, '🍼', 'Baby & Kids', 50],
  ['Organic Baby Food Pouches', '4-pack', 6.99, 8.99, '🧃', 'Baby & Kids', 65],
  ['Plant-Based Baby Wipes', '80 count', 5.99, 7.49, '🧻', 'Baby & Kids', 70],
  ['Grain-Free Dog Food', '4 lb bag', 19.99, 25.99, '🐕', 'Pet', 40],
  ['Organic Catnip Treats', '3 oz bag', 4.99, 6.49, '🐈', 'Pet', 55],

  // Everyday grocery, same two-tier member/retail pricing
  ['Bananas', 'per lb', 0.49, 0.69, '🍌', 'Produce', 220],
  ['Avocado', 'each', 1.29, 1.69, '🥑', 'Produce', 160],
  ['Roma Tomatoes', 'per lb', 1.69, 2.19, '🍅', 'Produce', 130],
  ['Carrots', '1 lb bag', 1.09, 1.49, '🥕', 'Produce', 110],
  ['Broccoli Crowns', 'each', 1.99, 2.59, '🥦', 'Produce', 90],
  ['Russet Potatoes', '5 lb bag', 3.49, 4.49, '🥔', 'Produce', 100],
  ['Red Bell Peppers', 'each', 1.19, 1.59, '🫑', 'Produce', 95],
  ['Baby Spinach', '5 oz bag', 2.99, 3.79, '🥬', 'Produce', 85],
  ['Whole Milk', '1 gallon', 3.49, 4.29, '🥛', 'Dairy', 95],
  ['Large Eggs', 'dozen', 2.99, 3.79, '🥚', 'Dairy', 120],
  ['Sharp Cheddar Cheese', '8 oz block', 3.99, 5.19, '🧀', 'Dairy', 75],
  ['Plain Greek Yogurt', '32 oz tub', 4.49, 5.79, '🍦', 'Dairy', 65],
  ['Salted Butter', '1 lb (4 sticks)', 4.29, 5.49, '🧈', 'Dairy', 70],
  ['Sourdough Bread', 'loaf', 3.99, 5.19, '🍞', 'Bakery', 55],
  ['Everything Bagels', 'pack of 6', 3.29, 4.29, '🥯', 'Bakery', 50],
  ['Butter Croissants', 'pack of 4', 4.99, 6.49, '🥐', 'Bakery', 45],
  ['Chocolate Chip Cookies', 'pack of 12', 4.49, 5.79, '🍪', 'Bakery', 60],
  ['Boneless Chicken Breast', 'per lb', 4.99, 6.49, '🍗', 'Meat & Seafood', 70],
  ['80/20 Ground Beef', 'per lb', 5.99, 7.79, '🥩', 'Meat & Seafood', 60],
  ['Atlantic Salmon Fillet', 'per lb', 9.49, 12.49, '🐟', 'Meat & Seafood', 35],
  ['Applewood Smoked Bacon', '12 oz pack', 6.49, 8.29, '🥓', 'Meat & Seafood', 55],
  ['Large Shrimp (peeled)', '1 lb bag', 10.99, 13.99, '🍤', 'Meat & Seafood', 30],
  ['Sparkling Water (12-pack)', '12 cans', 5.49, 6.99, '🥤', 'Beverages', 85],
  ['Orange Juice', '64 oz', 4.29, 5.49, '🧃', 'Beverages', 65],
  ['Whole Bean Coffee', '12 oz bag', 8.49, 10.99, '☕', 'Beverages', 50],
  ['Green Tea (20 bags)', 'box', 3.99, 5.19, '🍵', 'Beverages', 60],
  ['Frozen Mixed Berries', '16 oz bag', 5.49, 6.99, '🫐', 'Frozen', 60],
  ['Frozen Pizza (pepperoni)', 'each', 6.99, 8.99, '🍕', 'Frozen', 50],
  ['Vanilla Ice Cream', '1.5 qt tub', 5.99, 7.49, '🍨', 'Frozen', 45],
  ['Paper Towels', '6 rolls', 9.99, 12.99, '🧻', 'Household', 70],
  ['Laundry Detergent', '92 oz', 12.99, 16.99, '🧺', 'Household', 50],
  ['Trash Bags', '40-count', 8.99, 11.49, '🗑️', 'Household', 55],
];

const SLOTS = [
  'Today, 8–10 AM', 'Today, 12–2 PM', 'Today, 4–6 PM', 'Today, 7–9 PM',
  'Tomorrow, 8–10 AM', 'Tomorrow, 12–2 PM', 'Tomorrow, 4–6 PM', 'Tomorrow, 7–9 PM',
];

const insertProduct = db.prepare(`
  INSERT INTO products (id, name, unit, price, list_price, emoji, category, stock, active)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
`);
const insertSlot = db.prepare(`
  INSERT INTO delivery_slots (id, label, capacity, booked, active)
  VALUES (?, ?, 20, 0, 1)
`);
const insertUser = db.prepare(`
  INSERT INTO users (id, name, email, password_hash, is_admin, is_member, created_at)
  VALUES (?, ?, ?, ?, ?, ?, ?)
`);

const productCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
if (productCount === 0) {
  for (const p of PRODUCTS) insertProduct.run(uuid(), ...p);
  console.log(`Seeded ${PRODUCTS.length} products.`);
}

const slotCount = db.prepare('SELECT COUNT(*) AS c FROM delivery_slots').get().c;
if (slotCount === 0) {
  for (const label of SLOTS) insertSlot.run(uuid(), label);
  console.log(`Seeded ${SLOTS.length} delivery slots.`);
}

const adminEmail = 'admin@freshcart.test';
const existingAdmin = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
if (!existingAdmin) {
  const hash = bcrypt.hashSync('admin123', 10);
  insertUser.run(uuid(), 'Store Admin', adminEmail, hash, 1, 1, Date.now());
  console.log(`Seeded admin user: ${adminEmail} / admin123 (change this password!)`);
}

console.log('Seed complete.');
