import axios from 'axios';

export const DEFAULT_API_URL = 'https://smartschd-server.vercel.app';

export function getApiBaseUrl() {
  if (typeof window !== 'undefined') {
    const local = localStorage.getItem('VITE_API_URL') ||
                  localStorage.getItem('VITEAPIURL') ||
                  localStorage.getItem('BACKEND_URL');
    if (local && local.trim()) {
      return local.trim().replace(/\/+$/, '');
    }
  }

  const envUrl = import.meta.env.VITE_API_URL ||
                 import.meta.env.VITEAPIURL ||
                 import.meta.env.VITE_BACKEND_URL;

  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.trim().replace(/\/+$/, '');
  }

  return DEFAULT_API_URL;
}

export function setApiBaseUrl(url) {
  if (!url || !url.trim()) {
    localStorage.removeItem('VITE_API_URL');
    localStorage.removeItem('VITEAPIURL');
    localStorage.removeItem('BACKEND_URL');
  } else {
    const clean = url.trim().replace(/\/+$/, '');
    localStorage.setItem('VITE_API_URL', clean);
    localStorage.setItem('VITEAPIURL', clean);
    localStorage.setItem('BACKEND_URL', clean);
  }
  const updated = getApiBaseUrl();
  axios.defaults.baseURL = updated;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smartsched:api_url_changed', { detail: updated }));
  }
  return updated;
}

export const API = getApiBaseUrl();

// Set default baseURL for all Axios HTTP requests across the app
axios.defaults.baseURL = API;

// Attach JWT token automatically on every request
axios.interceptors.request.use((config) => {
  if (typeof window !== 'undefined') {
    const token = localStorage.getItem('smartsched_token');
    if (token) {
      config.headers = config.headers || {};
      config.headers.Authorization = `Bearer ${token}`;
    }
  }
  return config;
});

// Handle expired/invalid tokens cleanly
axios.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || '';
    if (status === 401 && !url.includes('/api/auth/login') && !url.includes('/api/auth/register')) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('smartsched_token');
        localStorage.removeItem('smartsched_user');
        window.dispatchEvent(new CustomEvent('smartsched:unauthorized'));
      }
    }
    return Promise.reject(error);
  }
);

export default API;
