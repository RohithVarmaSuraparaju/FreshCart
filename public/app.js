const API = '';

let products = [];
let cart = []; // [{productId, qty}]
let me = JSON.parse(localStorage.getItem('fc_user') || 'null');
let token = localStorage.getItem('fc_token') || null;
let activeCategory = 'All';
let slots = [];
let chosenSlotId = null;
let chosenAddressId = null;
let pendingOrder = null; // {orderId, clientSecret, total}
let stripe = null;
let cardElement = null;
let wishlistIds = new Set();
let addresses = [];
let appliedCoupon = null; // {code, discount}
let activeProductId = null; // product currently open in the review modal

function authHeaders() {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function api(path, options = {}) {
  const res = await fetch(API + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...authHeaders(), ...(options.headers || {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function effectivePrice(p) {
  return (me && me.isMember) ? p.price : p.list_price;
}

function money(n) {
  return `$${Number(n).toFixed(2)}`;
}

// ---------- Auth ----------
function setAuthUI() {
  const area = document.getElementById('auth-area');
  const historyBtn = document.getElementById('history-btn');
  const wishlistBtn = document.getElementById('wishlist-btn');
  const accountBtn = document.getElementById('account-btn');
  if (me) {
    historyBtn.style.display = '';
    wishlistBtn.style.display = '';
    accountBtn.style.display = '';
    area.innerHTML = `
      <span class="user-chip">${me.name}</span>
      ${me.isMember ? '<span class="member-pill">MEMBER</span>' : ''}
      ${me.isAdmin ? '<a href="admin.html" class="btn-link">Admin</a>' : ''}
      <button class="btn-link" id="logout-btn">Log out</button>
    `;
    document.getElementById('logout-btn').onclick = logout;
    loadWishlist();
    loadAddresses();
  } else {
    historyBtn.style.display = 'none';
    wishlistBtn.style.display = 'none';
    accountBtn.style.display = 'none';
    wishlistIds = new Set();
    addresses = [];
    area.innerHTML = `<button class="btn-link" id="login-open-btn">Log in / Sign up</button>`;
    document.getElementById('login-open-btn').onclick = () => openOverlay('auth-overlay');
  }
  renderMemberBanner();
}

function renderMemberBanner() {
  const banner = document.getElementById('member-banner');
  if (!me) {
    banner.style.display = 'flex';
    banner.style.justifyContent = 'center';
    banner.style.alignItems = 'center';
    banner.innerHTML = `Members get lower prices on every item. <button id="banner-join-btn">Join Membership</button>`;
    document.getElementById('banner-join-btn').onclick = () => openOverlay('auth-overlay');
    return;
  }
  banner.style.display = 'flex';
  banner.style.justifyContent = 'center';
  banner.style.alignItems = 'center';
  if (me.isMember) {
    banner.innerHTML = `You're a Member — saving on every item. <button id="banner-leave-btn">Leave membership</button>`;
    document.getElementById('banner-leave-btn').onclick = () => toggleMembership(false);
  } else {
    banner.innerHTML = `Join Membership to unlock lower prices on everything. <button id="banner-join-btn">Join now (demo)</button>`;
    document.getElementById('banner-join-btn').onclick = () => toggleMembership(true);
  }
}

async function toggleMembership(join) {
  try {
    const data = await api('/api/auth/membership', { method: 'PATCH', body: JSON.stringify({ join }) });
    me = data.user;
    token = data.token;
    localStorage.setItem('fc_user', JSON.stringify(me));
    localStorage.setItem('fc_token', token);
    setAuthUI();
    renderGrid();
    renderCart();
  } catch (e) {
    alert(e.message);
  }
}

function logout() {
  me = null;
  token = null;
  wishlistIds = new Set();
  addresses = [];
  localStorage.removeItem('fc_user');
  localStorage.removeItem('fc_token');
  setAuthUI();
  renderGrid();
  renderCart();
}

async function submitAuth(kind) {
  const errEl = document.getElementById('auth-error');
  errEl.textContent = '';
  try {
    let data;
    if (kind === 'login') {
      const email = document.getElementById('login-email').value;
      const password = document.getElementById('login-password').value;
      data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    } else {
      const name = document.getElementById('signup-name').value;
      const email = document.getElementById('signup-email').value;
      const password = document.getElementById('signup-password').value;
      const joinMembership = document.getElementById('auth-join-member').checked;
      data = await api('/api/auth/signup', { method: 'POST', body: JSON.stringify({ name, email, password, joinMembership }) });
    }
    me = data.user;
    token = data.token;
    localStorage.setItem('fc_user', JSON.stringify(me));
    localStorage.setItem('fc_token', token);
    closeOverlay('auth-overlay');
    setAuthUI();
    renderGrid();
    renderCart();
  } catch (e) {
    errEl.textContent = e.message;
  }
}

// ---------- Products / grid ----------
async function loadProducts() {
  products = await api('/api/products');
  buildCategoryChips();
  renderGrid();
}

function buildCategoryChips() {
  const cats = ['All', ...new Set(products.map(p => p.category))];
  const wrap = document.getElementById('category-chips');
  wrap.innerHTML = '';
  for (const c of cats) {
    const chip = document.createElement('button');
    chip.className = 'chip' + (c === activeCategory ? ' active' : '');
    chip.textContent = c;
    chip.onclick = () => { activeCategory = c; buildCategoryChips(); renderGrid(); };
    wrap.appendChild(chip);
  }
}

function renderGrid() {
  const grid = document.getElementById('grid');
  const q = (document.getElementById('search').value || '').toLowerCase();
  const isMember = !!(me && me.isMember);
  const filtered = products.filter(p =>
    (activeCategory === 'All' || p.category === activeCategory) &&
    p.name.toLowerCase().includes(q)
  );

  grid.innerHTML = '';
  if (filtered.length === 0) {
    grid.innerHTML = `<div class="empty-state">No products match.</div>`;
    return;
  }

  for (const p of filtered) {
    const inCart = cart.find(c => c.productId === p.id);
    const savingsPct = Math.round((1 - p.price / p.list_price) * 100);
    const priceRow = isMember
      ? `<div class="price-row"><span class="member-price">${money(p.price)}</span><span class="list-price">${money(p.list_price)}</span></div>`
      : `<div class="price-row"><span class="member-price">${money(p.list_price)}</span></div>
         <div class="savings-tag">Members pay ${money(p.price)} (save ${savingsPct}%)</div>`;
    const ratingRow = p.rating_count > 0
      ? `<button class="rating-row" data-review="${p.id}">${'★'.repeat(Math.round(p.rating_avg))}${'☆'.repeat(5 - Math.round(p.rating_avg))} <span>${p.rating_avg} (${p.rating_count})</span></button>`
      : `<button class="rating-row rating-empty" data-review="${p.id}">Be the first to review</button>`;
    const isWished = wishlistIds.has(p.id);

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      ${me ? `<button class="wish-btn ${isWished ? 'active' : ''}" data-wish="${p.id}" title="Wishlist">${isWished ? '💚' : '🤍'}</button>` : ''}
      <div class="emoji">${p.emoji}</div>
      <div class="name">${p.name}</div>
      <div class="unit">${p.unit}</div>
      ${ratingRow}
      ${priceRow}
      <div class="stock">${p.stock > 0 ? `${p.stock} in stock` : 'Out of stock'}</div>
      ${inCart ? `
        <div class="qty-stepper">
          <button data-dec="${p.id}">−</button>
          <span>${inCart.qty}</span>
          <button data-inc="${p.id}">+</button>
        </div>
      ` : `<button class="add-btn" data-add="${p.id}" ${p.stock <= 0 ? 'disabled' : ''}>Add to cart</button>`}
    `;
    grid.appendChild(card);
  }

  grid.querySelectorAll('[data-add]').forEach(btn => btn.onclick = () => addToCart(btn.dataset.add));
  grid.querySelectorAll('[data-inc]').forEach(btn => btn.onclick = () => changeQty(btn.dataset.inc, 1));
  grid.querySelectorAll('[data-dec]').forEach(btn => btn.onclick = () => changeQty(btn.dataset.dec, -1));
  grid.querySelectorAll('[data-wish]').forEach(btn => btn.onclick = () => toggleWishlist(btn.dataset.wish));
  grid.querySelectorAll('[data-review]').forEach(btn => btn.onclick = () => openProductReviews(btn.dataset.review));
}

// ---------- Cart ----------
function addToCart(productId) {
  const existing = cart.find(c => c.productId === productId);
  if (existing) existing.qty += 1;
  else cart.push({ productId, qty: 1 });
  renderGrid();
  renderCart();
}

function changeQty(productId, delta) {
  const item = cart.find(c => c.productId === productId);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) cart = cart.filter(c => c.productId !== productId);
  renderGrid();
  renderCart();
}

function cartTotals() {
  let subtotal = 0;
  for (const item of cart) {
    const p = products.find(pr => pr.id === item.productId);
    if (p) subtotal += effectivePrice(p) * item.qty;
  }
  const delivery = subtotal >= 35 || subtotal === 0 ? 0 : 4.99;
  let discount = 0;
  if (appliedCoupon) {
    discount = appliedCoupon.kind === 'percent'
      ? Math.round(subtotal * (appliedCoupon.value / 100) * 100) / 100
      : Math.min(appliedCoupon.value, subtotal);
  }
  const total = Math.max(0, subtotal - discount) + delivery;
  return { subtotal, delivery, discount, total };
}

function renderCart() {
  const countEl = document.getElementById('cart-count');
  countEl.textContent = cart.reduce((n, c) => n + c.qty, 0);

  const itemsEl = document.getElementById('cart-items');
  if (cart.length === 0) {
    itemsEl.innerHTML = `<div class="empty-state">Your cart is empty.</div>`;
  } else {
    itemsEl.innerHTML = cart.map(item => {
      const p = products.find(pr => pr.id === item.productId);
      if (!p) return '';
      const price = effectivePrice(p);
      return `
        <div class="cart-row">
          <span class="name">${p.emoji} ${p.name} × ${item.qty}</span>
          <span class="price">${money(price * item.qty)}</span>
          <button class="remove" data-remove="${item.productId}">✕</button>
        </div>`;
    }).join('');
    itemsEl.querySelectorAll('[data-remove]').forEach(btn => {
      btn.onclick = () => { cart = cart.filter(c => c.productId !== btn.dataset.remove); renderGrid(); renderCart(); };
    });
  }

  const { subtotal, delivery, discount, total } = cartTotals();
  document.getElementById('cart-totals').innerHTML = `
    <div class="row"><span>Subtotal</span><span>${money(subtotal)}</span></div>
    ${discount > 0 ? `<div class="row"><span>Coupon (${appliedCoupon.code})</span><span>−${money(discount)}</span></div>` : ''}
    <div class="row"><span>Delivery</span><span>${delivery === 0 ? 'Free' : money(delivery)}</span></div>
    <div class="row total"><span>Total</span><span>${money(total)}</span></div>
  `;
  document.getElementById('checkout-btn').disabled = cart.length === 0;
}

// ---------- Wishlist ----------
async function loadWishlist() {
  try {
    const rows = await api('/api/wishlist');
    wishlistIds = new Set(rows.map(r => r.id));
    document.getElementById('wishlist-count').textContent = wishlistIds.size;
    renderGrid();
  } catch (e) { /* non-fatal */ }
}

async function toggleWishlist(productId) {
  if (!me) { openOverlay('auth-overlay'); return; }
  try {
    if (wishlistIds.has(productId)) {
      await api(`/api/wishlist/${productId}`, { method: 'DELETE' });
      wishlistIds.delete(productId);
    } else {
      await api('/api/wishlist', { method: 'POST', body: JSON.stringify({ productId }) });
      wishlistIds.add(productId);
    }
    document.getElementById('wishlist-count').textContent = wishlistIds.size;
    renderGrid();
  } catch (e) {
    alert(e.message);
  }
}

function renderWishlistTab() {
  const wrap = document.getElementById('wishlist-list');
  const items = products.filter(p => wishlistIds.has(p.id));
  if (items.length === 0) {
    wrap.innerHTML = `<div class="empty-state">Your wishlist is empty.</div>`;
    return;
  }
  wrap.innerHTML = items.map(p => `
    <div class="history-order">
      <div class="top-row">
        <span>${p.emoji} ${p.name}</span>
        <span>${money(effectivePrice(p))}</span>
      </div>
      <button class="btn-link" data-add-from-wish="${p.id}">Add to cart</button>
      <button class="btn-link" data-remove-wish="${p.id}">Remove</button>
    </div>
  `).join('');
  wrap.querySelectorAll('[data-add-from-wish]').forEach(btn => btn.onclick = () => { addToCart(btn.dataset.addFromWish); });
  wrap.querySelectorAll('[data-remove-wish]').forEach(btn => btn.onclick = async () => { await toggleWishlist(btn.dataset.removeWish); renderWishlistTab(); });
}

// ---------- Product reviews ----------
async function openProductReviews(productId) {
  activeProductId = productId;
  const p = products.find(pr => pr.id === productId);
  document.getElementById('product-detail-head').innerHTML = `
    <div style="font-size:40px;">${p.emoji}</div>
    <h2 style="margin:4px 0;">${p.name}</h2>
    <div class="unit">${p.unit}</div>
  `;
  await loadReviews(productId);
  openOverlay('product-overlay');
}

async function loadReviews(productId) {
  try {
    const data = await api(`/api/products/${productId}/reviews`);
    document.getElementById('review-summary').innerHTML = data.count > 0
      ? `<strong>${'★'.repeat(Math.round(data.average))}${'☆'.repeat(5 - Math.round(data.average))} ${data.average}</strong> based on ${data.count} review${data.count === 1 ? '' : 's'}`
      : `No reviews yet.`;
    document.getElementById('review-list').innerHTML = data.reviews.map(r => `
      <div class="history-order">
        <div class="top-row"><span>${r.reviewer_name}</span><span>${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span></div>
        ${r.comment ? `<div style="margin-top:6px; font-size:0.9rem;">${r.comment}</div>` : ''}
      </div>
    `).join('');

    const formWrap = document.getElementById('review-form-wrap');
    if (!me) {
      formWrap.innerHTML = `<div class="empty-state">Log in to leave a review.</div>`;
      return;
    }
    const mine = data.reviews.find(r => r.isMine);
    formWrap.innerHTML = `
      <h3>${mine ? 'Update your review' : 'Leave a review'}</h3>
      <form id="review-form" class="auth-form">
        <label>Rating
          <select id="review-rating">
            ${[5, 4, 3, 2, 1].map(n => `<option value="${n}" ${mine && mine.rating === n ? 'selected' : ''}>${n} star${n === 1 ? '' : 's'}</option>`).join('')}
          </select>
        </label>
        <label>Comment (optional)<textarea id="review-comment" rows="3">${mine ? mine.comment || '' : ''}</textarea></label>
        <button type="submit" class="btn-primary">Submit</button>
      </form>
    `;
    document.getElementById('review-form').onsubmit = async (e) => {
      e.preventDefault();
      const rating = Number(document.getElementById('review-rating').value);
      const comment = document.getElementById('review-comment').value;
      try {
        await api(`/api/products/${productId}/reviews`, { method: 'POST', body: JSON.stringify({ rating, comment }) });
        await loadReviews(productId);
        await loadProducts();
      } catch (err) {
        alert(err.message);
      }
    };
  } catch (e) {
    alert(e.message);
  }
}

// ---------- Address book ----------
async function loadAddresses() {
  try {
    addresses = await api('/api/addresses');
  } catch (e) {
    addresses = [];
  }
}

function renderAddressTab() {
  const wrap = document.getElementById('address-list');
  if (addresses.length === 0) {
    wrap.innerHTML = `<div class="empty-state">No saved addresses yet.</div>`;
  } else {
    wrap.innerHTML = addresses.map(a => `
      <div class="history-order">
        <div class="top-row"><span>${a.label}${a.is_default ? ' <span class="member-pill">DEFAULT</span>' : ''}</span></div>
        <div style="font-size:0.9rem; margin:4px 0;">${a.line1}${a.line2 ? ', ' + a.line2 : ''}, ${a.city}, ${a.state} ${a.zip}</div>
        ${!a.is_default ? `<button class="btn-link" data-set-default="${a.id}">Make default</button>` : ''}
        <button class="btn-link" data-delete-addr="${a.id}">Delete</button>
      </div>
    `).join('');
    wrap.querySelectorAll('[data-set-default]').forEach(btn => btn.onclick = () => updateAddress(btn.dataset.setDefault, { isDefault: true }));
    wrap.querySelectorAll('[data-delete-addr]').forEach(btn => btn.onclick = () => deleteAddress(btn.dataset.deleteAddr));
  }
}

async function updateAddress(id, body) {
  try {
    await api(`/api/addresses/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    await loadAddresses();
    renderAddressTab();
  } catch (e) {
    alert(e.message);
  }
}

async function deleteAddress(id) {
  if (!confirm('Delete this address?')) return;
  try {
    await api(`/api/addresses/${id}`, { method: 'DELETE' });
    await loadAddresses();
    renderAddressTab();
  } catch (e) {
    alert(e.message);
  }
}

// ---------- Coupons ----------
async function applyCoupon() {
  const code = document.getElementById('coupon-input').value.trim();
  const msgEl = document.getElementById('coupon-message');
  msgEl.textContent = '';
  if (!code) return;
  const { subtotal } = cartTotals();
  try {
    const result = await api('/api/coupons/validate', { method: 'POST', body: JSON.stringify({ code, subtotal }) });
    appliedCoupon = { code: result.code, kind: result.kind, value: result.value };
    msgEl.style.color = 'var(--accent, #2e7d32)';
    msgEl.textContent = `Applied ${result.code}: −${money(result.discount)}`;
    renderCart();
  } catch (e) {
    appliedCoupon = null;
    msgEl.style.color = '';
    msgEl.textContent = e.message;
    renderCart();
  }
}

// ---------- Checkout flow: cart -> slot -> payment -> confirm ----------
async function openCheckout() {
  if (!me) {
    closeOverlay('cart-overlay');
    openOverlay('auth-overlay');
    return;
  }
  closeOverlay('cart-overlay');
  slots = await api('/api/slots');
  openSlotStep();
}

function openSlotStep() {
  const list = document.getElementById('slot-list');
  list.innerHTML = slots.map(s => {
    const remaining = s.capacity - s.booked;
    const full = remaining <= 0;
    return `<div class="slot-option ${full ? 'full' : ''}" data-slot="${s.id}">
      <span>${s.label}</span>
      <span>${full ? 'Full' : `${remaining} left`}</span>
    </div>`;
  }).join('');
  list.querySelectorAll('.slot-option:not(.full)').forEach(el => {
    el.onclick = () => pickSlot(el.dataset.slot);
  });
  openOverlay('slot-overlay');
}

async function pickSlot(slotId) {
  chosenSlotId = slotId;
  closeOverlay('slot-overlay');
  await openAddressStep();
}

async function openAddressStep() {
  await loadAddresses();
  const list = document.getElementById('checkout-address-list');
  if (addresses.length === 0) {
    list.innerHTML = `<div class="empty-state">No saved addresses yet — add one from "Manage addresses", or continue without one.</div>`;
    chosenAddressId = null;
  } else {
    list.innerHTML = addresses.map(a => `
      <div class="slot-option" data-pick-addr="${a.id}">
        <span>${a.label}${a.is_default ? ' ★' : ''}<br><small>${a.line1}, ${a.city}, ${a.state} ${a.zip}</small></span>
      </div>
    `).join('');
    list.querySelectorAll('[data-pick-addr]').forEach(el => {
      el.onclick = async () => { chosenAddressId = el.dataset.pickAddr; closeOverlay('checkout-address-overlay'); await openPayment(); };
    });
    // Default to the account's default address unless the shopper picks another one.
    chosenAddressId = (addresses.find(a => a.is_default) || addresses[0]).id;
  }
  openOverlay('checkout-address-overlay');
}

async function openPayment() {
  const errEl = document.getElementById('payment-error');
  errEl.textContent = '';
  const { subtotal, delivery, discount } = cartTotals();

  try {
    const order = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: cart.map(c => ({ productId: c.productId, qty: c.qty })),
        slotId: chosenSlotId,
        addressId: chosenAddressId || undefined,
        couponCode: appliedCoupon ? appliedCoupon.code : undefined,
      }),
    });
    pendingOrder = order;

    document.getElementById('payment-summary').innerHTML = `
      <div class="row" style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${money(subtotal)}</span></div>
      ${discount > 0 ? `<div class="row" style="display:flex; justify-content:space-between;"><span>Coupon</span><span>−${money(order.discount ?? discount)}</span></div>` : ''}
      <div class="row" style="display:flex; justify-content:space-between;"><span>Delivery</span><span>${delivery === 0 ? 'Free' : money(delivery)}</span></div>
      <div class="row total" style="display:flex; justify-content:space-between; font-weight:800; border-top:1px solid var(--border); margin-top:6px; padding-top:8px;">
        <span>Total</span><span>${money(order.total)}</span>
      </div>
    `;

    if (!stripe) {
      const config = await api('/api/config');
      if (!config.stripePublishableKey) {
        errEl.textContent = 'Stripe is not configured on the server yet (missing publishable key).';
        openOverlay('payment-overlay');
        return;
      }
      stripe = Stripe(config.stripePublishableKey);
    }
    const elements = stripe.elements();
    cardElement = elements.createElement('card');
    document.getElementById('card-element').innerHTML = '';
    cardElement.mount('#card-element');

    openOverlay('payment-overlay');
  } catch (e) {
    alert(e.message);
  }
}

async function submitPayment() {
  const errEl = document.getElementById('payment-error');
  errEl.textContent = '';
  if (!pendingOrder || !pendingOrder.clientSecret) {
    errEl.textContent = 'No payment to confirm — the order could not be created.';
    return;
  }
  const { error, paymentIntent } = await stripe.confirmCardPayment(pendingOrder.clientSecret, {
    payment_method: { card: cardElement },
  });
  if (error) {
    errEl.textContent = error.message;
    return;
  }
  closeOverlay('payment-overlay');
  cart = [];
  appliedCoupon = null;
  chosenAddressId = null;
  document.getElementById('coupon-input').value = '';
  document.getElementById('coupon-message').textContent = '';
  renderGrid();
  renderCart();
  document.getElementById('confirm-text').textContent =
    `Order ${pendingOrder.orderId.slice(0, 8)} for ${money(pendingOrder.total)} is ${paymentIntent.status === 'succeeded' ? 'confirmed' : paymentIntent.status}.`;
  openOverlay('confirm-overlay');
  pendingOrder = null;
}

// ---------- Order history ----------
async function openHistory() {
  try {
    const orders = await api('/api/orders/mine');
    const list = document.getElementById('history-list');
    if (orders.length === 0) {
      list.innerHTML = `<div class="empty-state">No orders yet.</div>`;
    } else {
      const cancellable = ['pending_payment', 'paid'];
      const TRACKING_STEPS = ['pending_payment', 'paid', 'preparing', 'out_for_delivery', 'delivered'];
      const STEP_LABELS = { pending_payment: 'Placed', paid: 'Paid', preparing: 'Preparing', out_for_delivery: 'Out for delivery', delivered: 'Delivered' };
      list.innerHTML = orders.map(o => {
        const terminalBad = o.status === 'cancelled' || o.status === 'payment_failed';
        const currentIdx = TRACKING_STEPS.indexOf(o.status);
        const tracker = terminalBad ? '' : `
          <div class="tracker">
            ${TRACKING_STEPS.map((s, i) => `
              <div class="tracker-step ${i <= currentIdx ? 'done' : ''}">
                <div class="tracker-dot"></div>
                <div class="tracker-label">${STEP_LABELS[s]}</div>
              </div>
            `).join('')}
          </div>`;
        const driverInfo = o.driver_name
          ? `<div style="font-size:0.85rem; margin-top:6px;">🚗 Driver: ${o.driver_name}${o.driver_phone ? ` (${o.driver_phone})` : ''}</div>`
          : '';
        const etaInfo = o.estimated_delivery
          ? `<div style="font-size:0.85rem; margin-top:4px;">⏱ Estimated delivery: ${o.estimated_delivery}</div>`
          : '';
        return `
        <div class="history-order">
          <div class="top-row">
            <span>${new Date(o.created_at).toLocaleString()}</span>
            <span class="status">${o.status.replace(/_/g, ' ')}</span>
          </div>
          ${tracker}
          <div style="margin:8px 0; font-size:0.9rem;">${o.items.map(it => `${it.name} × ${it.qty}`).join(', ')}</div>
          ${etaInfo}
          ${driverInfo}
          <div style="display:flex; justify-content:space-between; font-weight:700; margin-top:6px;">
            <span>${o.slot_label}</span><span>${money(o.total)}</span>
          </div>
          ${o.discount_amount > 0 ? `<div style="font-size:0.8rem; color:var(--muted);">Coupon ${o.coupon_code} applied: −${money(o.discount_amount)}</div>` : ''}
          ${cancellable.includes(o.status) ? `<button class="btn-link" data-cancel="${o.id}" style="margin-top:8px;">Cancel order</button>` : ''}
        </div>
      `;
      }).join('');
      list.querySelectorAll('[data-cancel]').forEach(btn => btn.onclick = () => cancelOrder(btn.dataset.cancel));
    }
    openOverlay('history-overlay');
  } catch (e) {
    alert(e.message);
  }
}

async function cancelOrder(orderId) {
  if (!confirm('Cancel this order?')) return;
  try {
    await api(`/api/orders/${orderId}/cancel`, { method: 'PATCH' });
    await openHistory();
  } catch (e) {
    alert(e.message);
  }
}

// ---------- Overlay helpers ----------
function openOverlay(id) { document.getElementById(id).style.display = 'flex'; }
function closeOverlay(id) { document.getElementById(id).style.display = 'none'; }

// ---------- Account overlay (profile / addresses / wishlist tabs) ----------
function showAuthPanel(which) {
  document.getElementById('login-form').style.display = which === 'login' ? 'flex' : 'none';
  document.getElementById('signup-form').style.display = which === 'signup' ? 'flex' : 'none';
  document.getElementById('forgot-form').style.display = which === 'forgot' ? 'flex' : 'none';
  document.getElementById('reset-form').style.display = which === 'reset' ? 'flex' : 'none';
  document.getElementById('auth-error').textContent = '';
}

function openAccountOverlay(initialTab) {
  const tab = initialTab || 'profile';
  document.getElementById('profile-name').value = me ? me.name : '';
  document.querySelectorAll('#account-overlay .tab-btn[data-account-tab]').forEach(b => b.classList.toggle('active', b.dataset.accountTab === tab));
  document.getElementById('account-profile-tab').style.display = tab === 'profile' ? '' : 'none';
  document.getElementById('account-addresses-tab').style.display = tab === 'addresses' ? '' : 'none';
  document.getElementById('account-wishlist-tab').style.display = tab === 'wishlist' ? '' : 'none';
  renderAddressTab();
  renderWishlistTab();
  openOverlay('account-overlay');
}

// ---------- Wiring ----------
document.querySelectorAll('[data-close]').forEach(btn => btn.onclick = () => closeOverlay(btn.dataset.close));

document.querySelectorAll('#auth-overlay .tab-btn[data-tab]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#auth-overlay .tab-btn[data-tab]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    showAuthPanel(btn.dataset.tab);
  };
});

document.querySelectorAll('#account-overlay .tab-btn[data-account-tab]').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('#account-overlay .tab-btn[data-account-tab]').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const tab = btn.dataset.accountTab;
    document.getElementById('account-profile-tab').style.display = tab === 'profile' ? '' : 'none';
    document.getElementById('account-addresses-tab').style.display = tab === 'addresses' ? '' : 'none';
    document.getElementById('account-wishlist-tab').style.display = tab === 'wishlist' ? '' : 'none';
    if (tab === 'addresses') renderAddressTab();
    if (tab === 'wishlist') renderWishlistTab();
  };
});

document.getElementById('login-form').onsubmit = (e) => { e.preventDefault(); submitAuth('login'); };
document.getElementById('signup-form').onsubmit = (e) => { e.preventDefault(); submitAuth('signup'); };

document.getElementById('forgot-password-link').onclick = () => showAuthPanel('forgot');
document.getElementById('back-to-login-link').onclick = () => showAuthPanel('login');
document.getElementById('back-to-login-link-2').onclick = () => showAuthPanel('login');

document.getElementById('forgot-form').onsubmit = async (e) => {
  e.preventDefault();
  const email = document.getElementById('forgot-email').value;
  const resultEl = document.getElementById('forgot-result');
  try {
    const data = await api('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
    resultEl.innerHTML = data.resetToken
      ? `${data.message}<br><strong>Dev-only reset token</strong> (no email provider configured): <code>${data.resetToken}</code>`
      : data.message;
    document.getElementById('reset-token').value = data.resetToken || '';
    showAuthPanel('reset');
  } catch (err) {
    document.getElementById('auth-error').textContent = err.message;
  }
};

document.getElementById('reset-form').onsubmit = async (e) => {
  e.preventDefault();
  const tokenVal = document.getElementById('reset-token').value;
  const password = document.getElementById('reset-password').value;
  try {
    await api('/api/auth/reset-password', { method: 'POST', body: JSON.stringify({ token: tokenVal, password }) });
    alert('Password updated — you can now log in with your new password.');
    showAuthPanel('login');
  } catch (err) {
    document.getElementById('auth-error').textContent = err.message;
  }
};

document.getElementById('profile-form').onsubmit = async (e) => {
  e.preventDefault();
  const name = document.getElementById('profile-name').value;
  const errEl = document.getElementById('profile-error');
  errEl.textContent = '';
  try {
    const data = await api('/api/auth/profile', { method: 'PATCH', body: JSON.stringify({ name }) });
    me = data.user;
    token = data.token;
    localStorage.setItem('fc_user', JSON.stringify(me));
    localStorage.setItem('fc_token', token);
    setAuthUI();
  } catch (err) {
    errEl.textContent = err.message;
  }
};

document.getElementById('address-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('address-error');
  errEl.textContent = '';
  const body = {
    label: document.getElementById('addr-label').value,
    line1: document.getElementById('addr-line1').value,
    line2: document.getElementById('addr-line2').value,
    city: document.getElementById('addr-city').value,
    state: document.getElementById('addr-state').value,
    zip: document.getElementById('addr-zip').value,
    phone: document.getElementById('addr-phone').value,
    isDefault: document.getElementById('addr-default').checked,
  };
  try {
    await api('/api/addresses', { method: 'POST', body: JSON.stringify(body) });
    await loadAddresses();
    renderAddressTab();
    e.target.reset();
  } catch (err) {
    errEl.textContent = err.message;
  }
};

document.getElementById('cart-btn').onclick = () => { renderCart(); openOverlay('cart-overlay'); };
document.getElementById('checkout-btn').onclick = openCheckout;
document.getElementById('pay-btn').onclick = submitPayment;
document.getElementById('history-btn').onclick = openHistory;
document.getElementById('account-btn').onclick = () => openAccountOverlay('profile');
document.getElementById('wishlist-btn').onclick = () => openAccountOverlay('wishlist');
document.getElementById('coupon-apply-btn').onclick = applyCoupon;
document.getElementById('checkout-address-skip-btn').onclick = async () => { chosenAddressId = null; closeOverlay('checkout-address-overlay'); await openPayment(); };
document.getElementById('checkout-address-manage-btn').onclick = () => { closeOverlay('checkout-address-overlay'); openAccountOverlay('addresses'); };
document.getElementById('search').oninput = renderGrid;

setAuthUI();
loadProducts();
