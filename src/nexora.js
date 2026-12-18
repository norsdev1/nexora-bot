// Nexora API ile konuşan yardımcı modül
const env = process.env;

const BASE_URL = (env.NEXORA_BASE_URL || 'https://nexorascanner.ac/api/v1').replace(/\/+$/, '');

function getPath(obj, path) {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

function authHeaders() {
  const headerName = env.NEXORA_AUTH_HEADER || 'Authorization';
  const headerValue =
    headerName.toLowerCase() === 'authorization' ? `Bearer ${env.NEXORA_API_KEY}` : env.NEXORA_API_KEY;
  return { [headerName]: headerValue, Accept: 'application/json' };
}

async function request(url, { method = 'GET', body } = {}) {
  const options = { method, headers: authHeaders() };
  if (body && method !== 'GET') {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  let res;
  try {
    res = await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }

  if (!res.ok) {
    const err = new Error(`API ${res.status}: ${data.message || data.error || text.slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// ---------- PIN oluşturma ----------
async function createPin({ requestedBy }) {
  const url = env.NEXORA_API_URL || `${BASE_URL}/user/pin`;
  const method = (env.NEXORA_HTTP_METHOD || 'GET').toUpperCase();
  const data = await request(url, { method, body: { requested_by: requestedBy } });

  const pin = getPath(data, env.NEXORA_PIN_FIELD || 'pin');
  if (!pin) throw new Error(`API cevabında PIN bulunamadı: ${JSON.stringify(data).slice(0, 200)}`);

  const status = getPath(data, env.NEXORA_STATUS_FIELD || 'status') || 'PENDING';

  let expiresAt = getPath(data, env.NEXORA_EXPIRES_FIELD || 'expiresAt');
  if (expiresAt) {
    const n = Number(expiresAt);
    expiresAt = Number.isFinite(n) ? new Date(n < 1e12 ? n * 1000 : n) : new Date(expiresAt);
  }
  if (!expiresAt || isNaN(expiresAt)) {
    const mins = Number(env.DEFAULT_EXPIRE_MINUTES || 15);
    expiresAt = new Date(Date.now() + mins * 60 * 1000);
  }

  return { pin: String(pin), status: String(status).toUpperCase(), expiresAt };
}

function downloadUrl(pin) {
  return (env.NEXORA_DOWNLOAD_URL || 'https://nexorascanner.ac/download?pin={pin}')
    .replace(/\{pin\}/g, encodeURIComponent(pin));
}

// ---------- Scan sonuçları ----------
function getScanStatus(pin) {
  return request(`${BASE_URL}/scan/${encodeURIComponent(pin)}/status`);
}

function getScanResult(pin) {
  return request(`${BASE_URL}/scan/${encodeURIComponent(pin)}`);
}

function getScanStats() {
  return request(`${BASE_URL}/scans/stats`);
}

function getMe() {
  return request(`${BASE_URL}/user/me`);
}

module.exports = { createPin, downloadUrl, getScanStatus, getScanResult, getScanStats, getMe };
