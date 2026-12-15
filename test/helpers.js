import { createApp } from '../src/http.js';

export const T0 = Date.parse('2026-11-10T02:45:00+05:30');
export const MIN = 60 * 1000;
export const HOUR = 60 * MIN;

export function createTestClock(start = T0) {
  let current = start;
  return {
    mode: 'test',
    now: () => new Date(current),
    advance(ms) {
      current += ms;
      return current;
    },
    currentMs() {
      return current;
    },
  };
}

export const USERS = {
  arun: { id: 'u_arun', name: 'Arun', role: 'technician' },
  priya: { id: 'u_priya', name: 'Priya', role: 'reliability_eng' },
  mohan: { id: 'u_mohan', name: 'Mohan', role: 'storekeeper' },
  manager: { id: 'u_manager', name: 'Plant Manager', role: 'approver' },
};

export const PINS = { arun: '1111', priya: '2222', mohan: '3333', manager: '4444' };

export async function startTestApp({ clock = createTestClock() } = {}) {
  const app = createApp({ dbPath: ':memory:', clock });
  const address = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${address.port}`;

  return {
    app,
    clock,
    base,
    async close() {
      await app.close();
    },
  };
}

export async function api(base, method, path, { cookie = null, body = undefined, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (cookie) requestHeaders.Cookie = cookie;
  let payload;
  if (body !== undefined) {
    requestHeaders['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${base}${path}`, { method, headers: requestHeaders, body: payload });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return {
    status: res.status,
    data,
    headers: res.headers,
    setCookies: res.headers.getSetCookie ? res.headers.getSetCookie() : [],
  };
}

export async function loginAs(base, pin) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin }),
  });
  if (res.status !== 200) throw new Error(`Login failed for PIN ${pin}: ${res.status} ${await res.text()}`);
  const setCookie = res.headers.getSetCookie()[0];
  const cookie = setCookie.split(';')[0];
  const data = await res.json();
  return { cookie, user: data.user, setCookie };
}

export function expectApiError(result, status, code) {
  if (result.status !== status) {
    throw new Error(`Expected HTTP ${status}, got ${result.status}: ${JSON.stringify(result.data)}`);
  }
  if (!result.data?.error || result.data.error.code !== code) {
    throw new Error(`Expected error code ${code}, got: ${JSON.stringify(result.data)}`);
  }
}
