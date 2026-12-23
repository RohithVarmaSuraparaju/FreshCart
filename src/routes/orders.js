const express = require('express');
const { v4: uuid } = require('uuid');
const db = require('../db');
const stripe = require('../stripe');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { isNonNegativeInt, cleanString } = require('../validate');
const { resolveCoupon } = require('./coupons');
const { syncMembershipExpiry } = require('../membership');

const router = express.Router();

// Fulfillment statuses an admin can move an order through, after Stripe has
// marked it paid. 'pending_payment' and 'payment_failed' are set by Stripe's
// webhook, never by this endpoint. 'cancelled' can be reached from anywhere
// before 'delivered'.
const ADMIN_STATUSES = ['paid', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];
// A customer may only cancel while nothing has been done to fulfill it yet.
const CUSTOMER_CANCELLABLE_FROM = ['pending_payment', 'paid'];

// Create an order: validates stock + slot, creates a real Stripe PaymentIntent,
// and returns a client_secret for the frontend to confirm payment with Stripe.js.
router.post('/', requireAuth, async (req, res) => {
  const { items, slotId, couponCode, addressId } = req.body || {};
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'items[] is required' });
  }
  if (items.length > 100) {
    return res.status(400).json({ error: 'A single order can hold at most 100 line items' });
  }
  for (const it of items) {
    if (!it || typeof it.productId !== 'string' || !isNonNegativeInt(it.qty) || it.qty < 1 || it.qty > 999) {
      return res.status(400).json({ error: 'Each item needs a productId (string) and a qty between 1 and 999' });
    }
  }
  if (typeof slotId !== 'string') {
    return res.status(400).json({ error: 'slotId is required' });
  }
  const slot = db.prepare('SELECT * FROM delivery_slots WHERE id = ? AND active = 1').get(slotId);
  if (!slot) return res.status(400).json({ error: 'Invalid delivery slot' });
  if (slot.booked >= slot.capacity) return res.status(409).json({ error: 'That delivery slot is full' });

  let address = null;
  if (addressId !== undefined && addressId !== null) {
    if (typeof addressId !== 'string') return res.status(400).json({ error: 'addressId must be a string' });
    address = db.prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?').get(addressId, req.user.sub);
    if (!address) return res.status(400).json({ error: 'Invalid delivery address' });
  }

  // Membership is re-checked against the DB right now — never trust a client-claimed
  // status, and never trust client-sent prices either. A lapsed membership
  // plan is corrected here too, so an expired member can't still get member pricing.
  const buyer = syncMembershipExpiry(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.sub));
  const isMember = !!(buyer && buyer.is_member);

  // Validate items + compute price server-side (never trust client-sent prices)
  let subtotal = 0;
  const resolvedItems = [];
  for (const it of items) {
    const product = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(it.productId);
    if (!product) return res.status(400).json({ error: `Unknown product: ${it.productId}` });
    if (product.stock < it.qty) return res.status(409).json({ error: `Not enough stock for ${product.name}` });
    const unitPrice = isMember ? product.price : (product.list_price ?? product.price);
    subtotal += unitPrice * it.qty;
    resolvedItems.push({ product, qty: it.qty, unitPrice });
  }
  const delivery = subtotal >= 35 ? 0 : 4.99;

  let discount = 0;
  let appliedCode = null;
  if (couponCode !== undefined && couponCode !== null && couponCode !== '') {
    const result = resolveCoupon(couponCode, subtotal);
    if (result.error) return res.status(400).json({ error: result.error });
    discount = result.discount;
    appliedCode = result.coupon.code;
  }

  const total = Math.max(0, subtotal - discount) + delivery;
  const orderId = uuid();

  let paymentIntent;
  try {
    paymentIntent = await stripe.paymentIntents.create({
      amount: Math.round(total * 100), // Stripe uses cents
      currency: 'usd',
      metadata: { orderId, userId: req.user.sub },
      automatic_payment_methods: { enabled: true },
    });
  } catch (e) {
    return res.status(502).json({
      error: 'Could not create payment with Stripe',
      detail: e.message,
    });
  }

  const insertOrder = db.prepare(`
    INSERT INTO orders (id, user_id, slot_id, subtotal, delivery_fee, total, status, stripe_payment_intent_id, coupon_code, discount_amount, address_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?, ?)
  `);
  const insertItem = db.prepare(`
    INSERT INTO order_items (id, order_id, product_id, name, unit_price, qty)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const decrementStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
  const bookSlot = db.prepare('UPDATE delivery_slots SET booked = booked + 1 WHERE id = ?');
  const incrementCouponUse = db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE code = ?');

  const tx = db.transaction(() => {
    insertOrder.run(orderId, req.user.sub, slotId, subtotal, delivery, total, paymentIntent.id, appliedCode, discount, addressId || null, Date.now());
    for (const { product, qty, unitPrice } of resolvedItems) {
      insertItem.run(uuid(), orderId, product.id, product.name, unitPrice, qty);
      decrementStock.run(qty, product.id);
    }
    bookSlot.run(slotId);
    if (appliedCode) incrementCouponUse.run(appliedCode);
  });
  tx();

  res.status(201).json({
    orderId,
    total,
    discount,
    clientSecret: paymentIntent.client_secret, // frontend uses this with Stripe.js to confirm the card
    status: 'pending_payment',
  });
});

// Stripe calls this when a payment succeeds or fails (configure in Stripe dashboard / `stripe listen`)
router.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET);
  } catch (e) {
    return res.status(400).send(`Webhook signature verification failed: ${e.message}`);
  }

  if (event.type === 'payment_intent.succeeded') {
    const pi = event.data.object;
    const last4 = pi.charges?.data?.[0]?.payment_method_details?.card?.last4 || null;
    db.prepare(`UPDATE orders SET status = 'paid', card_last4 = ? WHERE stripe_payment_intent_id = ?`)
      .run(last4, pi.id);
  } else if (event.type === 'payment_intent.payment_failed') {
    const pi = event.data.object;
    db.prepare(`UPDATE orders SET status = 'payment_failed' WHERE stripe_payment_intent_id = ?`).run(pi.id);
  }

  res.json({ received: true });
});

// Admin: move an order forward (or cancel it) through fulfillment.
router.patch('/admin/:id/status', requireAuth, requireAdmin, (req, res) => {
  const { status } = req.body || {};
  if (!ADMIN_STATUSES.includes(status)) {
    return res.status(400).json({ error: `status must be one of: ${ADMIN_STATUSES.join(', ')}` });
  }
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (order.status === 'delivered' || order.status === 'cancelled') {
    return res.status(409).json({ error: `Order is already ${order.status} and cannot be changed` });
  }

  if (status === 'cancelled') {
    restoreStockAndSlot(order);
  }
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id));
});

// Admin: set an estimated delivery note, internal notes, and/or the assigned
// driver on an order (driver assignment is what powers the customer-facing
// delivery tracker once an order is out for delivery).
router.patch('/admin/:id/details', requireAuth, requireAdmin, (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const estimatedDelivery = req.body?.estimatedDelivery !== undefined
    ? cleanString(req.body.estimatedDelivery, 100)
    : order.estimated_delivery;
  const adminNotes = req.body?.adminNotes !== undefined
    ? cleanString(req.body.adminNotes, 2000) || ''
    : order.admin_notes;
  const driverName = req.body?.driverName !== undefined
    ? cleanString(req.body.driverName, 100)
    : order.driver_name;
  const driverPhone = req.body?.driverPhone !== undefined
    ? cleanString(req.body.driverPhone, 30)
    : order.driver_phone;

  db.prepare('UPDATE orders SET estimated_delivery = ?, admin_notes = ?, driver_name = ?, driver_phone = ? WHERE id = ?')
    .run(estimatedDelivery, adminNotes, driverName, driverPhone, req.params.id);
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id));
});

// Customer: live tracking view for one of their own orders — the ordered
// fulfillment steps plus which one has been reached, the estimated delivery
// window, and the assigned driver's contact info once one is on the way.
const TRACKING_STEPS = ['pending_payment', 'paid', 'preparing', 'out_for_delivery', 'delivered'];
router.get('/:id/tracking', requireAuth, (req, res) => {
  const order = db.prepare(`
    SELECT o.*, s.label AS slot_label
    FROM orders o JOIN delivery_slots s ON s.id = o.slot_id
    WHERE o.id = ? AND o.user_id = ?
  `).get(req.params.id, req.user.sub);
  if (!order) return res.status(404).json({ error: 'Order not found' });

  const cancelled = order.status === 'cancelled' || order.status === 'payment_failed';
  const currentIndex = TRACKING_STEPS.indexOf(order.status);
  res.json({
    orderId: order.id,
    status: order.status,
    cancelled,
    steps: cancelled ? [] : TRACKING_STEPS,
    currentStepIndex: cancelled ? -1 : currentIndex,
    slotLabel: order.slot_label,
    estimatedDelivery: order.estimated_delivery,
    driverName: order.driver_name,
    driverPhone: order.driver_phone,
    total: order.total,
  });
});

// Customer: cancel their own order, before it's started being fulfilled.
router.patch('/:id/cancel', requireAuth, (req, res) => {
  const order = db.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(req.params.id, req.user.sub);
  if (!order) return res.status(404).json({ error: 'Order not found' });
  if (!CUSTOMER_CANCELLABLE_FROM.includes(order.status)) {
    return res.status(409).json({ error: `An order that is ${order.status} can no longer be cancelled — contact support` });
  }
  restoreStockAndSlot(order);
  db.prepare(`UPDATE orders SET status = 'cancelled' WHERE id = ?`).run(order.id);
  res.json(db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id));
});

function restoreStockAndSlot(order) {
  const items = db.prepare('SELECT product_id, qty FROM order_items WHERE order_id = ?').all(order.id);
  const restoreStock = db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  const releaseSlot = db.prepare('UPDATE delivery_slots SET booked = MAX(0, booked - 1) WHERE id = ?');
  const releaseCoupon = db.prepare('UPDATE coupons SET used_count = MAX(0, used_count - 1) WHERE code = ?');
  const tx = db.transaction(() => {
    for (const it of items) restoreStock.run(it.qty, it.product_id);
    releaseSlot.run(order.slot_id);
    if (order.coupon_code) releaseCoupon.run(order.coupon_code);
  });
  tx();
}

// A signed-in user's own order history
router.get('/mine', requireAuth, (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, s.label AS slot_label, a.lat AS dest_lat, a.lng AS dest_lng, a.line1 AS dest_line1
    FROM orders o
    JOIN delivery_slots s ON s.id = o.slot_id
    LEFT JOIN addresses a ON a.id = o.address_id
    WHERE o.user_id = ?
    ORDER BY o.created_at DESC
  `).all(req.user.sub);

  const itemsStmt = db.prepare('SELECT product_id, name, unit_price, qty FROM order_items WHERE order_id = ?');
  for (const o of orders) o.items = itemsStmt.all(o.id);

  res.json(orders);
});

// Admin: every order in the system
router.get('/admin', requireAuth, requireAdmin, (req, res) => {
  const orders = db.prepare(`
    SELECT o.*, u.name AS customer_name, u.email AS customer_email, s.label AS slot_label
    FROM orders o
    JOIN users u ON u.id = o.user_id
    JOIN delivery_slots s ON s.id = o.slot_id
    ORDER BY o.created_at DESC
  `).all();

  const itemsStmt = db.prepare('SELECT product_id, name, unit_price, qty FROM order_items WHERE order_id = ?');
  for (const o of orders) o.items = itemsStmt.all(o.id);

  res.json(orders);
});

module.exports = router;
