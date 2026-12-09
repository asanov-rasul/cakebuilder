import axios from 'axios';

const API_BASE = import.meta.env.REACT_APP_API_URL || import.meta.env.VITE_API_URL || 'http://localhost:5000';

const api = axios.create({
  baseURL: `${API_BASE}/api`,
  headers: { 'Content-Type': 'application/json' },
});

// Attach JWT token to every request
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cb_token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Handle 401 globally
api.interceptors.response.use(
  (res) => res,
  (err) => {
    // A failed login is answered with 401 too; that must show the error on
    // the login form, not reload the page.
    const isLogin = err.config?.url?.includes('/auth/login');
    if (err.response?.status === 401 && !isLogin) {
      localStorage.removeItem('cb_token');
      localStorage.removeItem('cb_user');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

// Auth
export const authAPI = {
  login: (data) => api.post('/auth/login', data),
  register: (data) => api.post('/auth/register', data),
  me: () => api.get('/auth/me'),
};

// Shops (public)
export const shopAPI = {
  getConfig: (slug) => api.get(`/shops/${slug}/config`),
  getMy: () => api.get('/shops/my'),
  updateMy: (data) => api.put('/shops/my', data),
  getMenu: () => api.get('/shops/my/menu'),
  addMenuItem: (type, data) => api.post(`/shops/my/menu/${type}`, data),
  updateMenuItem: (type, id, data) => api.patch(`/shops/my/menu/${type}/${id}`, data),
  deleteMenuItem: (type, id) => api.delete(`/shops/my/menu/${type}/${id}`),
  telegram: () => api.get('/shops/my/telegram'),
  telegramLink: () => api.post('/shops/my/telegram/link'),
  telegramUnlink: () => api.delete('/shops/my/telegram'),
  // Storefront funnel counter; never blocks or breaks the page.
  event: (slug, event) => api.post(`/shops/${slug}/events`, { event }).catch(() => {}),
};

// Orders
export const orderAPI = {
  create: (data) => api.post('/orders', data),
  getShopOrders: (params) => api.get('/orders/shop', { params }),
  getStats: () => api.get('/orders/shop/stats'),
  updateStatus: (id, status) => api.patch(`/orders/${id}/status`, { status }),
  getOne: (id) => api.get(`/orders/shop/${id}`),
  analytics: (days) => api.get('/orders/shop/analytics', { params: { days } }),
  track: (token) => api.get(`/orders/track/${token}`),
};

// The customer's status page for an order.
export const trackUrl = (token) => `${window.location.origin}/order/${token}`;

// Admin
export const adminAPI = {
  getStats: () => api.get('/admin/stats'),
  getShops: () => api.get('/admin/shops'),
  createShop: (data) => api.post('/admin/shops', data),
  updateShop: (id, data) => api.patch(`/admin/shops/${id}`, data),
  deleteShop: (id) => api.delete(`/admin/shops/${id}`),
  getOrders: () => api.get('/admin/orders'),
  getUsers: () => api.get('/admin/users'),
};

export default api;
