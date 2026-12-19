# FreshCart Market — Backend + Frontend

A real, working full-stack grocery app: its own signup/login (independent of any third-party
account), a SQLite database, two-tier pricing (member price vs. retail price), Stripe
payment processing, delivery slot booking, admin endpoints for managing inventory and
orders — and a real frontend (`public/`) served by this same server, using genuine
`fetch()` calls and Stripe.js, not mocked data.

This has been built and tested end-to-end: signup (as a member or not), login, membership
toggling, admin auth gating, products (with both prices), slots, and order creation (with
server-side price resolution) all verified to work. The one thing that **can't** be tested
until you add your own Stripe key is the payment confirmation step itself — that requires a
real Stripe account.

## 1. Install

```bash
npm install
```

## 2. Configure

```bash
cp .env.example .env
```

Then edit `.env`:
- `JWT_SECRET` — any long random string (used to sign login tokens).
- `STRIPE_SECRET_KEY` — get a **free test-mode key** at https://dashboard.stripe.com/test/apikeys
  (starts with `sk_test_...`). Test mode lets you process fake payments with
  [Stripe's test card numbers](https://docs.stripe.com/testing#cards) — no real money moves.
- `STRIPE_PUBLISHABLE_KEY` — the matching publishable key (starts with `pk_test_...`); the
  frontend fetches this from `/api/config` at load time, so it never needs to be hardcoded.
- `STRIPE_WEBHOOK_SECRET` — run `stripe listen --forward-to localhost:4000/api/orders/webhook`
  (requires the free [Stripe CLI](https://docs.stripe.com/stripe-cli)) and it will print this value.

## 3. Seed sample data

```bash
npm run seed
```

This creates ~60 products — everyday groceries (Produce, Dairy, Bakery, Meat & Seafood,
Beverages, Frozen, Household) alongside wellness lines (Pantry, Snacks, Supplements,
Beauty & Home, Baby & Kids, Pet) — each with a member price and a retail price, 8
delivery slots, and an admin account:
- **Email:** `admin@freshcart.test`
- **Password:** `admin123` (change this immediately in a real deployment)

## 4. Run it

```bash
npm run dev
```

Open **http://localhost:4000** — that's the real frontend, served by this same server. The
API itself lives under `/api/...` (change `PORT` in `.env` if needed).

## Membership & pricing

Every product has a `price` (member) and `list_price` (retail). A signed-in user's
`is_member` flag in the database is the **only** thing that decides which price they're
charged — the backend never trusts a membership status or price the client sends. Shopping
without a membership is fully supported (open storefront, not a paywall); joining or leaving
membership is a demo toggle (`PATCH /api/auth/membership`) standing in for what would be a
real Stripe Subscription in production.

## API overview

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/signup` | — | Create an account (optionally joining membership) |
| POST | `/api/auth/login` | — | Get a login token |
| PATCH | `/api/auth/membership` | user | Join or leave membership (demo toggle) |
| GET | `/api/config` | — | Non-secret frontend config (Stripe publishable key) |
| GET | `/api/products` | — | Storefront product list, with member + retail prices |
| GET | `/api/slots` | — | Delivery slots with remaining capacity |
| POST | `/api/orders` | user | Create an order + Stripe PaymentIntent (price resolved server-side) |
| POST | `/api/orders/webhook` | Stripe signature | Stripe calls this when payment succeeds/fails |
| GET | `/api/orders/mine` | user | Your own order history |
| GET | `/api/products/admin` | admin | All products, including inactive |
| POST \| PATCH \| DELETE | `/api/products/admin[/:id]` | admin | Manage inventory |
| GET | `/api/orders/admin` | admin | Every order from every customer |

Auth is a normal `Authorization: Bearer <token>` header, using the token returned by
signup/login/membership toggle. Prices and membership status are always recalculated
server-side from the database — the backend never trusts anything the frontend sends.

## How payment actually works

1. The frontend calls `POST /api/orders` with the cart and chosen delivery slot.
2. The backend re-checks the signed-in user's membership status in the database, validates
   stock, computes the real total at the correct price tier, and asks Stripe to create a
   **PaymentIntent** — a real API call to Stripe.
3. The backend returns a `clientSecret`. The frontend uses
   [Stripe.js](https://docs.stripe.com/js) (`stripe.confirmCardPayment(clientSecret, {...})`)
   to collect the actual card number and confirm the charge **directly with Stripe** — the
   card number never touches this backend, which is both required by Stripe and the right
   way to stay out of PCI-DSS scope.
4. Stripe calls `/api/orders/webhook` to report whether the payment succeeded, and the
   order's status updates accordingly.

## The frontend (`public/`)

Plain HTML/CSS/JS, no build step, served directly by this Express server (`express.static`):
- `index.html` — markup for the storefront, cart, auth, delivery slot, payment, and order
  history overlays.
- `styles.css` — warm cream/green palette.
- `app.js` — all client logic: real `fetch()` calls to this backend's own API (no mocking),
  membership join/leave, member vs. retail price rendering, and a genuine Stripe Elements
  card form for checkout.

## Deploying this for real

This runs anywhere Node.js does. Common options:
- **Railway / Render / Fly.io** — simplest; push this folder, set the `.env` values as
  environment variables in their dashboard, done. Since the frontend is served by this same
  server, there's nothing separate to deploy or point at each other.
- **A VPS** (e.g. DigitalOcean) — run it behind nginx with a process manager like `pm2`.
- **Database**: SQLite (used here) is fine for a single server. For multiple servers or
  heavier traffic, swap `better-sqlite3` for Postgres (the SQL in `src/db.js` is close to
  standard SQL and would need only minor changes).

Whichever you pick, make sure to:
1. Set `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` to **live** keys only when you're
   ready to accept real payments.
2. Register your real webhook URL (`https://yourdomain.com/api/orders/webhook`) in the
   Stripe dashboard and use the webhook secret it gives you.
3. Set a strong, unique `JWT_SECRET`.
4. Change the seeded admin password.
5. Replace the membership-toggle demo endpoint with a real Stripe Subscription flow before
   taking real membership payments.
