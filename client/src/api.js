/* ==========================================================================
   api.js — Lớp gọi API backend Express (mọi request đi qua /api)
   Token đăng nhập lưu ở localStorage, tự gắn vào header Authorization
   ========================================================================== */
const BASE = '/api';
const TOKEN_KEY = 'pmbanhang_token';

export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = t => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

/* --------------------------------------------------------------------------
   Xử lý phiên hết hạn (401) ở MỘT chỗ:
   Trước đây nếu token cũ/hết hạn thì trang Dashboard chỉ hiện dòng đỏ
   "Chưa đăng nhập hoặc phiên đã hết hạn" mà không đá về trang đăng nhập,
   nên nhìn như app bị lỗi. Giờ mọi request 401 đều báo cho App biết
   để xoá token và hiện lại màn hình đăng nhập.
   -------------------------------------------------------------------------- */
let onUnauthorized = null;
export const setUnauthorizedHandler = fn => { onUnauthorized = fn; };

/** Gọi API chung, tự bóc lỗi { error } để hiển thị lên UI */
async function request(path, options = {}) {
  const token = getToken();
  const res = await fetch(BASE + path, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  // Token hết hạn / bị thu hồi -> xoá token và báo App quay về trang đăng nhập
  if (res.status === 401 && token && path !== '/auth/login') {
    setToken('');
    if (onUnauthorized) onUnauthorized();
  }

  if (!res.ok) throw new Error((data && data.error) || `Lỗi ${res.status}`);
  return data;
}

const qs = params => {
  const p = new URLSearchParams();
  Object.entries(params || {}).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== '') p.set(k, v);
  });
  const s = p.toString();
  return s ? `?${s}` : '';
};

export const api = {
  bootstrap: () => request('/bootstrap'),
  dashboard: (range = {}) => request('/dashboard' + qs(range)),

  auth: {
    login: (username, password) =>
      request('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
    logout: () => request('/auth/logout', { method: 'POST' }),
    me: () => request('/auth/me'),
    sessions: () => request('/auth/sessions'),
    revokeSession: id => request(`/auth/sessions/${id}`, { method: 'DELETE' }),
    logoutAll: (allUsers = false) =>
      request('/auth/logout-all', { method: 'POST', body: JSON.stringify({ allUsers }) }),
  },

  auditLogs: {
    list: () => request('/audit-logs'),
  },

  users: {
    list: () => request('/users'),
    create: body => request('/users', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: id => request(`/users/${id}`, { method: 'DELETE' }),
    changeMyPassword: (current, next) =>
      request('/users/me/password', { method: 'PUT', body: JSON.stringify({ current, next }) }),
  },

  settings: {
    get: () => request('/settings'),
    update: body => request('/settings', { method: 'PUT', body: JSON.stringify(body) }),
  },

  maintenance: {
    status: () => request('/maintenance'),
  },

  // Địa chỉ LAN để mở app trên điện thoại cùng WiFi
  lanInfo: () => request('/lan-info'),

  backup: {
    // Tải file JSON sao lưu toàn bộ dữ liệu
    download: async () => {
      const res = await fetch(BASE + '/backup', {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Không tải được bản sao lưu');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `pmbanhang-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    },
    restore: data => request('/restore', { method: 'POST', body: JSON.stringify(data) }),
  },

  categories: {
    list: () => request('/categories'),
    create: body => request('/categories', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/categories/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: id => request(`/categories/${id}`, { method: 'DELETE' }),
  },

  products: {
    list: () => request('/products'),
    create: body => request('/products', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/products/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: id => request(`/products/${id}`, { method: 'DELETE' }),
    importStock: (id, body) => request(`/products/${id}/import`, { method: 'POST', body: JSON.stringify(body) }),
  },

  stockMoves: {
    list: (productId = '') => request('/stock-moves' + qs({ productId })),
  },

  importOrders: {
    list: () => request('/import-orders'),
    create: body => request('/import-orders', { method: 'POST', body: JSON.stringify(body) }),
  },

  suppliers: {
    list: () => request('/suppliers'),
    create: body => request('/suppliers', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/suppliers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: id => request(`/suppliers/${id}`, { method: 'DELETE' }),
    pay: (id, body) => request(`/suppliers/${id}/pay`, { method: 'POST', body: JSON.stringify(body) }),
    detail: id => request(`/suppliers/${id}/detail`),
  },

  customers: {
    list: (type = '') => request('/customers' + qs({ type })),
    create: body => request('/customers', { method: 'POST', body: JSON.stringify(body) }),
    update: (id, body) => request(`/customers/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
    remove: id => request(`/customers/${id}`, { method: 'DELETE' }),
    pay: (id, body) => request(`/customers/${id}/pay`, { method: 'POST', body: JSON.stringify(body) }),
    debtDetail: id => request(`/customers/${id}/debt-detail`),
  },

  payments: {
    list: () => request('/payments'),
  },

  invoices: {
    list: (params = {}) => request('/invoices' + qs(params)),
    create: body => request('/invoices', { method: 'POST', body: JSON.stringify(body) }),
    pay: (id, body) => request(`/invoices/${id}/pay`, { method: 'POST', body: JSON.stringify(body) }),
    cancel: id => request(`/invoices/${id}/cancel`, { method: 'PATCH' }),
  },

  reports: {
    revenue: (params = {}) => request('/reports/revenue' + qs(params)),
  },
};
