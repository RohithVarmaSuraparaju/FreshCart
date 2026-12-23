const db = require('./db');

// Single source of truth for membership tiers — both the API and the
// frontend read pricing from here (via GET /api/membership/plans) so the
// numbers can never drift between client and server.
const PLANS = {
  monthly: { id: 'monthly', label: 'Monthly', months: 1, pricePerMonth: 9.99 },
  quarterly: { id: 'quarterly', label: '3-Month', months: 3, pricePerMonth: 8.49 },
  biannual: { id: 'biannual', label: '6-Month', months: 6, pricePerMonth: 7.49 },
  annual: { id: 'annual', label: '12-Month', months: 12, pricePerMonth: 5.99 },
};

function planList() {
  const basePrice = PLANS.monthly.pricePerMonth;
  return Object.values(PLANS).map(p => ({
    id: p.id,
    label: p.label,
    months: p.months,
    pricePerMonth: p.pricePerMonth,
    totalPrice: Math.round(p.pricePerMonth * p.months * 100) / 100,
    savingsPct: p.id === 'monthly' ? 0 : Math.round((1 - p.pricePerMonth / basePrice) * 100),
  }));
}

function addMonths(timestamp, months) {
  const d = new Date(timestamp);
  d.setMonth(d.getMonth() + months);
  return d.getTime();
}

// If a user's membership has lapsed (demo plans don't auto-renew), flip them
// back to non-member pricing. Called lazily wherever membership status is
// read, so there's no need for a background job — a stale flag is corrected
// the next time it matters (login, or pricing an order).
function syncMembershipExpiry(user) {
  if (!user || !user.is_member || !user.membership_expires_at) return user;
  if (user.membership_expires_at > Date.now()) return user;
  db.prepare('UPDATE users SET is_member = 0, membership_plan = NULL, membership_expires_at = NULL WHERE id = ?')
    .run(user.id);
  return { ...user, is_member: 0, membership_plan: null, membership_expires_at: null };
}

module.exports = { PLANS, planList, addMonths, syncMembershipExpiry };
