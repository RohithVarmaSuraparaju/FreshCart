require('dotenv').config();
const path = require('path');
const express = require('express');
const cors = require('cors');

const authRoutes = require('./routes/auth');
const productRoutes = require('./routes/products');
const slotRoutes = require('./routes/slots');
const orderRoutes = require('./routes/orders');
const wishlistRoutes = require('./routes/wishlist');
const reviewRoutes = require('./routes/reviews');
const couponRoutes = require('./routes/coupons');
const addressRoutes = require('./routes/addresses');
const analyticsRoutes = require('./routes/analytics');
const { STORE_LOCATION } = require('./storeLocation');

const app = express();

// Stripe webhook needs the raw body, so it's mounted BEFORE express.json()
app.use('/api/orders/webhook', express.raw({ type: 'application/json' }));

app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'freshcart-backend' }));

// Non-secret config the frontend needs at load time. The Stripe SECRET key never
// leaves this endpoint's scope — only the publishable key is exposed here.
app.get('/api/config', (req, res) => {
  res.json({ stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '' });
});

// Fixed coordinates of the (demo) store, so the live delivery map can draw a
// start point without hardcoding the same numbers on the client.
app.get('/api/store-location', (req, res) => {
  res.json(STORE_LOCATION);
});

app.use('/api/auth', authRoutes);
app.use('/api/products', productRoutes);
app.use('/api/slots', slotRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api', reviewRoutes); // mounts /api/products/:id/reviews
app.use('/api/coupons', couponRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/admin/analytics', analyticsRoutes);

// Serve the real frontend (public/) from this same server.
app.use(express.static(path.join(__dirname, '..', 'public')));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error' });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`FreshCart backend listening on http://localhost:${PORT}`);
});
