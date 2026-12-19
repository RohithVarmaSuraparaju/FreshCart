const API = '';

let adminToken = localStorage.getItem('fc_admin_token') || null;
let adminUser = JSON.parse(localStorage.getItem('fc_admin_user') || 'null');
let products = [];
let orders = [];
let coupons = [];
const LOW_STOCK_THRESHOLD = 10;

function authHeaders() {
  return adminToken ? { Authorization: `Bearer ${adminToken}` } : {};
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

function money(n) { return `$${Number(n).toFixed(2)}`; }

function showDashboard() {
  document.getElementById('login-screen').style.display = 'none';
  document.getElementById('dashboard').style.display = 'block';
  document.getElementById('auth-area').innerHTML = `
    <span class="user-chip">${adminUser.name}</span>
    <button class="btn-link" id="logout-btn">Log out</button>
  `;
  document.getElementById('logout-btn').onclick = logout;
  loadProducts();
  loadOrders();
  loadCoupons();
}

function showLogin() {
  document.getElementById('login-screen').style.display = 'flex';
  document.getElementById('dashboard').style.display = 'none';
  document.getElementById('auth-area').innerHTML = '';
}

function logout() {
  adminToken = null;
  adminUser = null;
  localStorage.removeItem('fc_admin_token');
  localStorage.removeItem('fc_admin_user');
  showLogin();
}

document.getElementById('admin-login-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('auth-error');
  errEl.textContent = '';
  const email = document.getElementById('admin-email').value;
  const password = document.getElementById('admin-password').value;
  try {
    const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!data.user.isAdmin) {
      errEl.textContent = 'This account does not have admin access.';
      return;
    }
    adminToken = data.token;
    adminUser = data.user;
    localStorage.setItem('fc_admin_token', adminToken);
    localStorage.setItem('fc_admin_user', JSON.stringify(adminUser));
    showDashboard();
  } catch (e2) {
    errEl.textContent = e2.message;
  }
};

// ---------- View switching ----------
const VIEWS = ['products', 'orders', 'coupons', 'analytics'];
document.querySelectorAll('.chip[data-view]').forEach(chip => {
  chip.onclick = () => {
    document.querySelectorAll('.chip[data-view]').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    for (const v of VIEWS) document.getElementById(`view-${v}`).style.display = v === chip.dataset.view ? 'block' : 'none';
    if (chip.dataset.view === 'analytics') loadAnalytics();
  };
});

// ---------- Products ----------
async function loadProducts() {
  try {
    products = await api('/api/products/admin');
    renderProducts();
  } catch (e) {
    alert(e.message);
  }
}

function renderProducts() {
  const tbody = document.getElementById('products-tbody');
  tbody.innerHTML = products.map(p => {
    const outOfStock = p.stock <= 0;
    const lowStock = !outOfStock && p.stock <= LOW_STOCK_THRESHOLD;
    return `
    <tr class="${outOfStock ? 'out-of-stock-row' : lowStock ? 'low-stock-row' : ''}">
      <td>${p.emoji || ''} ${p.name}</td>
      <td>${p.category}</td>
      <td>${p.unit}</td>
      <td>${money(p.price)}</td>
      <td>${money(p.list_price ?? p.price)}</td>
      <td>${p.stock} ${lowStock ? '<span class="low-stock-tag">LOW</span>' : ''}</td>
      <td>${p.active ? 'Yes' : 'No'}</td>
      <td class="row-actions">
        <button data-edit="${p.id}">Edit</button>
        <button class="danger" data-delete="${p.id}">Delete</button>
      </td>
    </tr>
  `;
  }).join('');
  tbody.querySelectorAll('[data-edit]').forEach(btn => btn.onclick = () => openProductModal(btn.dataset.edit));
  tbody.querySelectorAll('[data-delete]').forEach(btn => btn.onclick = () => deleteProduct(btn.dataset.delete));

  const lowCount = products.filter(p => p.stock > 0 && p.stock <= LOW_STOCK_THRESHOLD).length;
  const outCount = products.filter(p => p.stock <= 0).length;
  const badge = document.getElementById('low-stock-badge');
  if (lowCount || outCount) {
    badge.style.display = '';
    badge.textContent = `${lowCount} low stock, ${outCount} out of stock`;
  } else {
    badge.style.display = 'none';
  }
}

function openProductModal(productId) {
  const form = document.getElementById('product-form');
  form.reset();
  document.getElementById('product-error').textContent = '';
  if (productId) {
    const p = products.find(pr => pr.id === productId);
    document.getElementById('product-modal-title').textContent = 'Edit product';
    document.getElementById('product-id').value = p.id;
    document.getElementById('p-name').value = p.name;
    document.getElementById('p-category').value = p.category;
    document.getElementById('p-unit').value = p.unit;
    document.getElementById('p-emoji').value = p.emoji || '';
    document.getElementById('p-price').value = p.price;
    document.getElementById('p-list-price').value = p.list_price ?? '';
    document.getElementById('p-stock').value = p.stock;
    document.getElementById('p-active').checked = !!p.active;
  } else {
    document.getElementById('product-modal-title').textContent = 'Add product';
    document.getElementById('product-id').value = '';
    document.getElementById('p-active').checked = true;
  }
  document.getElementById('product-overlay').style.display = 'flex';
}

document.getElementById('new-product-btn').onclick = () => openProductModal(null);
document.querySelectorAll('[data-close]').forEach(btn => btn.onclick = () => {
  document.getElementById(btn.dataset.close).style.display = 'none';
});

document.getElementById('product-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('product-error');
  errEl.textContent = '';
  const id = document.getElementById('product-id').value;
  const payload = {
    name: document.getElementById('p-name').value,
    category: document.getElementById('p-category').value,
    unit: document.getElementById('p-unit').value,
    emoji: document.getElementById('p-emoji').value || '🛒',
    price: parseFloat(document.getElementById('p-price').value),
    listPrice: document.getElementById('p-list-price').value ? parseFloat(document.getElementById('p-list-price').value) : undefined,
    stock: parseInt(document.getElementById('p-stock').value, 10),
    active: document.getElementById('p-active').checked,
  };
  try {
    if (id) {
      await api(`/api/products/admin/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
    } else {
      await api('/api/products/admin', { method: 'POST', body: JSON.stringify(payload) });
    }
    document.getElementById('product-overlay').style.display = 'none';
    await loadProducts();
  } catch (e2) {
    errEl.textContent = e2.message;
  }
};

async function deleteProduct(id) {
  if (!confirm('Delete this product? This cannot be undone.')) return;
  try {
    await api(`/api/products/admin/${id}`, { method: 'DELETE' });
    await loadProducts();
  } catch (e) {
    alert(e.message);
  }
}

// ---------- Orders ----------
async function loadOrders() {
  try {
    orders = await api('/api/orders/admin');
    renderOrders();
  } catch (e) {
    alert(e.message);
  }
}

const NEXT_STATUSES = ['paid', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];

function renderOrders() {
  const tbody = document.getElementById('orders-tbody');
  tbody.innerHTML = orders.map(o => {
    const itemsText = o.items.map(it => `${it.name} ×${it.qty}`).join(', ');
    const locked = o.status === 'delivered' || o.status === 'cancelled';
    const options = NEXT_STATUSES.map(s => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s.replace(/_/g, ' ')}</option>`).join('');
    const couponText = o.discount_amount > 0 ? `<br><span style="color:var(--muted); font-size:0.78rem;">Coupon ${o.coupon_code}: −${money(o.discount_amount)}</span>` : '';
    return `
      <tr>
        <td>${new Date(o.created_at).toLocaleString()}</td>
        <td>${o.customer_name}<br><span style="color:var(--muted); font-size:0.78rem;">${o.customer_email}</span></td>
        <td>${itemsText}</td>
        <td>${o.slot_label}</td>
        <td>${money(o.total)}${couponText}</td>
        <td><span style="text-transform:capitalize;">${o.status.replace(/_/g, ' ')}</span></td>
        <td>
          ${locked
            ? '—'
            : `<select class="status-select" data-order="${o.id}">${options}</select>`}
        </td>
        <td><button data-details="${o.id}">Details</button></td>
      </tr>
    `;
  }).join('');
  tbody.querySelectorAll('[data-order]').forEach(sel => {
    sel.onchange = () => updateOrderStatus(sel.dataset.order, sel.value);
  });
  tbody.querySelectorAll('[data-details]').forEach(btn => btn.onclick = () => openOrderDetails(btn.dataset.details));
}

async function updateOrderStatus(orderId, status) {
  try {
    await api(`/api/orders/admin/${orderId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
    await loadOrders();
  } catch (e) {
    alert(e.message);
    await loadOrders();
  }
}

// ---------- Order details: ETA, driver assignment, internal notes ----------
function openOrderDetails(orderId) {
  const o = orders.find(x => x.id === orderId);
  if (!o) return;
  document.getElementById('order-details-error').textContent = '';
  document.getElementById('od-order-id').value = o.id;
  document.getElementById('od-eta').value = o.estimated_delivery || '';
  document.getElementById('od-driver-name').value = o.driver_name || '';
  document.getElementById('od-driver-phone').value = o.driver_phone || '';
  document.getElementById('od-notes').value = o.admin_notes || '';
  document.getElementById('order-details-overlay').style.display = 'flex';
}

document.getElementById('order-details-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('order-details-error');
  errEl.textContent = '';
  const orderId = document.getElementById('od-order-id').value;
  const payload = {
    estimatedDelivery: document.getElementById('od-eta').value,
    driverName: document.getElementById('od-driver-name').value,
    driverPhone: document.getElementById('od-driver-phone').value,
    adminNotes: document.getElementById('od-notes').value,
  };
  try {
    await api(`/api/orders/admin/${orderId}/details`, { method: 'PATCH', body: JSON.stringify(payload) });
    document.getElementById('order-details-overlay').style.display = 'none';
    await loadOrders();
  } catch (e2) {
    errEl.textContent = e2.message;
  }
};

// ---------- Coupons ----------
async function loadCoupons() {
  try {
    coupons = await api('/api/coupons/admin');
    renderCoupons();
  } catch (e) {
    alert(e.message);
  }
}

function renderCoupons() {
  const tbody = document.getElementById('coupons-tbody');
  if (coupons.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="color:var(--muted); text-align:center; padding:20px;">No coupons yet.</td></tr>`;
    return;
  }
  tbody.innerHTML = coupons.map(c => `
    <tr>
      <td>${c.code}</td>
      <td>${c.kind === 'percent' ? 'Percent' : 'Fixed'}</td>
      <td>${c.kind === 'percent' ? c.value + '%' : money(c.value)}</td>
      <td>${c.min_order ? money(c.min_order) : '—'}</td>
      <td>${c.used_count}${c.max_uses != null ? ' / ' + c.max_uses : ''}</td>
      <td>${c.active ? 'Yes' : 'No'}</td>
      <td class="row-actions">
        <button data-toggle-coupon="${c.code}">${c.active ? 'Deactivate' : 'Activate'}</button>
        <button class="danger" data-delete-coupon="${c.code}">Delete</button>
      </td>
    </tr>
  `).join('');
  tbody.querySelectorAll('[data-toggle-coupon]').forEach(btn => btn.onclick = () => toggleCoupon(btn.dataset.toggleCoupon));
  tbody.querySelectorAll('[data-delete-coupon]').forEach(btn => btn.onclick = () => deleteCoupon(btn.dataset.deleteCoupon));
}

async function toggleCoupon(code) {
  const c = coupons.find(x => x.code === code);
  try {
    await api(`/api/coupons/admin/${code}`, { method: 'PATCH', body: JSON.stringify({ active: !c.active }) });
    await loadCoupons();
  } catch (e) {
    alert(e.message);
  }
}

async function deleteCoupon(code) {
  if (!confirm(`Delete coupon ${code}?`)) return;
  try {
    await api(`/api/coupons/admin/${code}`, { method: 'DELETE' });
    await loadCoupons();
  } catch (e) {
    alert(e.message);
  }
}

document.getElementById('new-coupon-btn').onclick = () => {
  document.getElementById('coupon-form').reset();
  document.getElementById('coupon-form-error').textContent = '';
  document.getElementById('coupon-overlay').style.display = 'flex';
};

document.getElementById('coupon-form').onsubmit = async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('coupon-form-error');
  errEl.textContent = '';
  const payload = {
    code: document.getElementById('c-code').value,
    kind: document.getElementById('c-kind').value,
    value: parseFloat(document.getElementById('c-value').value),
    minOrder: document.getElementById('c-min-order').value ? parseFloat(document.getElementById('c-min-order').value) : 0,
    maxUses: document.getElementById('c-max-uses').value ? parseInt(document.getElementById('c-max-uses').value, 10) : null,
    expiresAt: document.getElementById('c-expires').value || undefined,
  };
  try {
    await api('/api/coupons/admin', { method: 'POST', body: JSON.stringify(payload) });
    document.getElementById('coupon-overlay').style.display = 'none';
    await loadCoupons();
  } catch (e2) {
    errEl.textContent = e2.message;
  }
};

// ---------- Analytics ----------
async function loadAnalytics() {
  try {
    const a = await api('/api/admin/analytics');
    renderAnalytics(a);
  } catch (e) {
    alert(e.message);
  }
}

function renderAnalytics(a) {
  document.getElementById('analytics-stats').innerHTML = `
    <div class="stat-tile"><div class="stat-value">${money(a.revenue)}</div><div class="stat-label">Revenue</div></div>
    <div class="stat-tile"><div class="stat-value">${a.orderCount}</div><div class="stat-label">Orders</div></div>
    <div class="stat-tile"><div class="stat-value">${money(a.avgOrderValue)}</div><div class="stat-label">Avg order value</div></div>
    <div class="stat-tile"><div class="stat-value">${a.lowStock.length}</div><div class="stat-label">Low-stock items</div></div>
  `;

  const maxRevenue = Math.max(1, ...a.revenueByDay.map(d => d.revenue));
  document.getElementById('revenue-chart').innerHTML = a.revenueByDay.map(d => {
    const pct = Math.round((d.revenue / maxRevenue) * 100);
    const shortDay = d.day.slice(5); // MM-DD
    return `
      <div class="bar-col" title="${d.day}: ${money(d.revenue)} (${d.orders} orders)">
        <div class="bar" style="height:${Math.max(2, pct)}%"></div>
        <div class="bar-label">${shortDay}</div>
      </div>
    `;
  }).join('');

  const tbody = document.getElementById('top-products-tbody');
  tbody.innerHTML = a.topProducts.length
    ? a.topProducts.map(p => `<tr><td>${p.name}</td><td>${p.unitsSold}</td><td>${money(p.revenue)}</td></tr>`).join('')
    : `<tr><td colspan="3" style="color:var(--muted); text-align:center; padding:20px;">No sales yet.</td></tr>`;
}

// ---------- Init ----------
if (adminToken && adminUser && adminUser.isAdmin) {
  showDashboard();
} else {
  showLogin();
}
