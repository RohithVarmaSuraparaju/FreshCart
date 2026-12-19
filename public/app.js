const API = '';

let products = [];
let cart = []; // [{productId, qty}]
let me = JSON.parse(localStorage.getItem('fc_user') || 'null');
let token = localStorage.getItem('fc_token') || null;
let activeCategory = 'All';
let slots = [];
let chosenSlotId = null;
let pendingOrder = null; // {orderId, clientSecret, total}
let stripe = null;
let cardElement = null;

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
  if (me) {
    historyBtn.style.display = '';
    area.innerHTML = `
      <span class="user-chip">${me.name}</span>
      ${me.isMember ? '<span class="member-pill">MEMBER</span>' : ''}
      ${me.isAdmin ? '<a href="admin.html" class="btn-link">Admin</a>' : ''}
      <button class="btn-link" id="logout-btn">Log out</button>
    `;
    document.getElementById('logout-btn').onclick = logout;
  } else {
    historyBtn.style.display = 'none';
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

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div class="emoji">${p.emoji}</div>
      <div class="name">${p.name}</div>
      <div class="unit">${p.unit}</div>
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
  return { subtotal, delivery, total: subtotal + delivery };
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

  const { subtotal, delivery, total } = cartTotals();
  document.getElementById('cart-totals').innerHTML = `
    <div class="row"><span>Subtotal</span><span>${money(subtotal)}</span></div>
    <div class="row"><span>Delivery</span><span>${delivery === 0 ? 'Free' : money(delivery)}</span></div>
    <div class="row total"><span>Total</span><span>${money(total)}</span></div>
  `;
  document.getElementById('checkout-btn').disabled = cart.length === 0;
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
  await openPayment();
}

async function openPayment() {
  const errEl = document.getElementById('payment-error');
  errEl.textContent = '';
  const { subtotal, delivery, total } = cartTotals();

  try {
    const order = await api('/api/orders', {
      method: 'POST',
      body: JSON.stringify({
        items: cart.map(c => ({ productId: c.productId, qty: c.qty })),
        slotId: chosenSlotId,
      }),
    });
    pendingOrder = order;

    document.getElementById('payment-summary').innerHTML = `
      <div class="row" style="display:flex; justify-content:space-between;"><span>Subtotal</span><span>${money(subtotal)}</span></div>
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
      list.innerHTML = orders.map(o => `
        <div class="history-order">
          <div class="top-row">
            <span>${new Date(o.created_at).toLocaleString()}</span>
            <span class="status">${o.status.replace(/_/g, ' ')}</span>
          </div>
          <div style="margin:8px 0; font-size:0.9rem;">${o.items.map(it => `${it.name} × ${it.qty}`).join(', ')}</div>
          <div style="display:flex; justify-content:space-between; font-weight:700;">
            <span>${o.slot_label}</span><span>${money(o.total)}</span>
          </div>
          ${cancellable.includes(o.status) ? `<button class="btn-link" data-cancel="${o.id}" style="margin-top:8px;">Cancel order</button>` : ''}
        </div>
      `).join('');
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

// ---------- Wiring ----------
document.querySelectorAll('[data-close]').forEach(btn => btn.onclick = () => closeOverlay(btn.dataset.close));

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.onclick = () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('login-form').style.display = btn.dataset.tab === 'login' ? 'flex' : 'none';
    document.getElementById('signup-form').style.display = btn.dataset.tab === 'signup' ? 'flex' : 'none';
    document.getElementById('auth-error').textContent = '';
  };
});

document.getElementById('login-form').onsubmit = (e) => { e.preventDefault(); submitAuth('login'); };
document.getElementById('signup-form').onsubmit = (e) => { e.preventDefault(); submitAuth('signup'); };

document.getElementById('cart-btn').onclick = () => { renderCart(); openOverlay('cart-overlay'); };
document.getElementById('checkout-btn').onclick = openCheckout;
document.getElementById('pay-btn').onclick = submitPayment;
document.getElementById('history-btn').onclick = openHistory;
document.getElementById('search').oninput = renderGrid;

setAuthUI();
loadProducts();
