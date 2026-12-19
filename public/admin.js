const API = '';

let adminToken = localStorage.getItem('fc_admin_token') || null;
let adminUser = JSON.parse(localStorage.getItem('fc_admin_user') || 'null');
let products = [];
let orders = [];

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
document.querySelectorAll('.chip[data-view]').forEach(chip => {
  chip.onclick = () => {
    document.querySelectorAll('.chip[data-view]').forEach(c => c.classList.remove('active'));
    chip.classList.add('active');
    document.getElementById('view-products').style.display = chip.dataset.view === 'products' ? 'block' : 'none';
    document.getElementById('view-orders').style.display = chip.dataset.view === 'orders' ? 'block' : 'none';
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
  tbody.innerHTML = products.map(p => `
    <tr class="${p.stock <= 0 ? 'out-of-stock-row' : ''}">
      <td>${p.emoji || ''} ${p.name}</td>
      <td>${p.category}</td>
      <td>${p.unit}</td>
      <td>${money(p.price)}</td>
      <td>${money(p.list_price ?? p.price)}</td>
      <td>${p.stock}</td>
      <td>${p.active ? 'Yes' : 'No'}</td>
      <td class="row-actions">
        <button data-edit="${p.id}">Edit</button>
        <button class="danger" data-delete="${p.id}">Delete</button>
      </td>
    </tr>
  `).join('');
  tbody.querySelectorAll('[data-edit]').forEach(btn => btn.onclick = () => openProductModal(btn.dataset.edit));
  tbody.querySelectorAll('[data-delete]').forEach(btn => btn.onclick = () => deleteProduct(btn.dataset.delete));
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
    return `
      <tr>
        <td>${new Date(o.created_at).toLocaleString()}</td>
        <td>${o.customer_name}<br><span style="color:var(--muted); font-size:0.78rem;">${o.customer_email}</span></td>
        <td>${itemsText}</td>
        <td>${o.slot_label}</td>
        <td>${money(o.total)}</td>
        <td><span style="text-transform:capitalize;">${o.status.replace(/_/g, ' ')}</span></td>
        <td>
          ${locked
            ? '—'
            : `<select class="status-select" data-order="${o.id}">${options}</select>`}
        </td>
      </tr>
    `;
  }).join('');
  tbody.querySelectorAll('[data-order]').forEach(sel => {
    sel.onchange = () => updateOrderStatus(sel.dataset.order, sel.value);
  });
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

// ---------- Init ----------
if (adminToken && adminUser && adminUser.isAdmin) {
  showDashboard();
} else {
  showLogin();
}
