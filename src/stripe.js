require('dotenv').config();
const Stripe = require('stripe');

if (!process.env.STRIPE_SECRET_KEY || process.env.STRIPE_SECRET_KEY.includes('replace_me')) {
  console.warn(
    '[stripe] STRIPE_SECRET_KEY is not set to a real key yet. ' +
    'Payment endpoints will fail until you add a Stripe test key to .env — see README.md.'
  );
}

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY || 'sk_test_missing', {
  apiVersion: '2024-06-20',
});

module.exports = stripe;
