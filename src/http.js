import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError } from './errors.js';
import {
  SESSION_COOKIE,
  authenticatePin,
  createSession,
  deleteSession,
  getSessionUser,
} from './auth.js';
import { createClock } from './clock.js';
import { openDatabase } from './db.js';
import { MaintenanceService } from './domain.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_BODY_BYTES = 256 * 1024;
const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const STATIC_FILES = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/favicon.svg': ['favicon.svg', 'image/svg+xml'],
};

function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
}

function sendJson(res, status, payload) {
  if (res.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendStatic(res, body, contentType) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function parseCookies(header) {
  const cookies = {};
  if (!header) return cookies;
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const rawValue = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

function sessionCookie(token, maxAgeSeconds) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new AppError(400, 'INVALID_PATH', 'Malformed URL path.');
  }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let tooLarge = false;
    const chunks = [];

    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) chunks.push(chunk);
    });

    req.on('end', () => {
      if (tooLarge) {
        reject(new AppError(413, 'BODY_TOO_LARGE', 'Request body is too large.'));
        return;
      }
      if (size === 0) {
        resolve({});
        return;
      }
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (!contentType.startsWith('application/json')) {
        reject(new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Use Content-Type: application/json.'));
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        reject(new AppError(400, 'INVALID_JSON', 'Request body must be valid JSON.'));
        return;
      }
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        reject(new AppError(400, 'INVALID_BODY', 'Request body must be a JSON object.'));
        return;
      }
      resolve(parsed);
    });

    req.on('error', (error) => reject(error));
  });
}

/**
 * Builds the HTTP app around a fresh or existing SQLite database.
 * Exported for tests, which inject an in-memory dbPath and a controllable clock.
 */
export function createApp({
  dbPath = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'maintenance.db'),
  clock = null,
  realNow = Date.now,
  sessionTtlMs = DEFAULT_SESSION_TTL_MS,
} = {}) {
  const db = openDatabase(dbPath, { realNow });
  const plantClock = clock ?? createClock(db, { realNow });
  const service = new MaintenanceService(db, plantClock);

  async function handle(req, res) {
    applySecurityHeaders(res);
    try {
      const method = req.method || 'GET';
      const url = new URL(req.url || '/', 'http://localhost');
      const pathname = url.pathname;

      // ---- Static SPA assets ------------------------------------------------
      if (!pathname.startsWith('/api/')) {
        if (method === 'GET' && Object.hasOwn(STATIC_FILES, pathname)) {
          const [fileName, contentType] = STATIC_FILES[pathname];
          const filePath = path.join(PUBLIC_DIR, fileName);
          try {
            const body = fs.readFileSync(filePath);
            sendStatic(res, body, contentType);
          } catch {
            sendJson(res, 404, { error: { code: 'NOT_FOUND', message: `Static asset ${fileName} is missing.` } });
          }
          return;
        }
        sendJson(res, 404, { error: { code: 'NOT_FOUND', message: 'Not found.' } });
        return;
      }

      const cookies = parseCookies(req.headers.cookie);
      const token = cookies[SESSION_COOKIE] || null;

      // ---- Public API routes ------------------------------------------------
      if (pathname === '/api/health' && method === 'GET') {
        sendJson(res, 200, {
          ok: true,
          service: 'unit2-maintenance-desk',
          now: service.nowIso(),
          clock_mode: plantClock.mode ?? 'custom',
        });
        return;
      }

      if (pathname === '/api/auth/login' && method === 'POST') {
        const body = await readJson(req);
        const user = authenticatePin(db, body.pin);
        if (!user) throw new AppError(401, 'INVALID_PIN', 'Incorrect PIN. Try one of the demo accounts or check the PIN.');
        const session = createSession(db, user.id, realNow(), sessionTtlMs);
        res.setHeader('Set-Cookie', sessionCookie(session.token, Math.floor(sessionTtlMs / 1000)));
        sendJson(res, 200, { user, now: service.nowIso() });
        return;
      }

      if (pathname === '/api/auth/logout' && method === 'POST') {
        if (token) deleteSession(db, token);
        res.setHeader('Set-Cookie', sessionCookie('', 0));
        sendJson(res, 200, { ok: true });
        return;
      }

      // ---- Everything below requires a valid session ------------------------
      const user = getSessionUser(db, token, realNow());
      if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Please sign in to continue.');

      if (pathname === '/api/auth/me' && method === 'GET') {
        sendJson(res, 200, { user, now: service.nowIso() });
        return;
      }

      // ---- Reads ------------------------------------------------------------
      if (pathname === '/api/assets' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), assets: service.listAssets() });
        return;
      }

      if (pathname === '/api/pm-schedules' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), pm_schedules: service.listPmSchedules() });
        return;
      }

      if (pathname === '/api/spares' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), spares: service.listSpares() });
        return;
      }

      if (pathname === '/api/purchase-requisitions' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), purchase_requisitions: service.listPurchaseRequisitions() });
        return;
      }

      if (pathname === '/api/work-orders' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), work_orders: service.listWorkOrders() });
        return;
      }

      if (pathname === '/api/work-orders' && method === 'POST') {
        const body = await readJson(req);
        const workOrder = service.createWorkOrder(user, body);
        sendJson(res, 201, { now: service.nowIso(), work_order: workOrder });
        return;
      }

      let match = pathname.match(/^\/api\/work-orders\/([^/]+)$/);
      if (match && method === 'GET') {
        const workOrder = service.getWorkOrder(decodeSegment(match[1]));
        sendJson(res, 200, { now: service.nowIso(), work_order: workOrder });
        return;
      }

      match = pathname.match(/^\/api\/work-orders\/([^/]+)\/transition$/);
      if (match && method === 'POST') {
        const body = await readJson(req);
        const workOrder = service.transitionWorkOrder(user, decodeSegment(match[1]), body.to_status, body.note);
        sendJson(res, 200, { now: service.nowIso(), work_order: workOrder });
        return;
      }

      match = pathname.match(/^\/api\/work-orders\/([^/]+)\/issue-spare$/);
      if (match && method === 'POST') {
        const body = await readJson(req);
        const result = service.issueSpare(user, decodeSegment(match[1]), body);
        sendJson(res, 201, { now: service.nowIso(), ...result });
        return;
      }

      if (pathname === '/api/issue-preview' && method === 'GET') {
        const workOrderId = url.searchParams.get('work_order_id');
        const spareId = url.searchParams.get('spare_id');
        const qtyRaw = url.searchParams.get('qty');
        if (!workOrderId) throw new AppError(400, 'VALIDATION_ERROR', 'work_order_id is required.');
        if (!spareId) throw new AppError(400, 'VALIDATION_ERROR', 'spare_id is required.');
        if (qtyRaw === null || !/^\d+$/.test(qtyRaw) || Number(qtyRaw) < 1) {
          throw new AppError(400, 'VALIDATION_ERROR', 'qty must be an integer between 1 and 10000.');
        }
        const allowPreempt = ['true', '1'].includes(String(url.searchParams.get('allow_preempt') || '').toLowerCase());
        const preview = service.previewIssue(workOrderId, spareId, Number(qtyRaw), allowPreempt);
        sendJson(res, 200, { now: service.nowIso(), preview });
        return;
      }

      if (pathname === '/api/metrics' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), metrics: service.getMetrics() });
        return;
      }

      if (pathname === '/api/notifications' && method === 'GET') {
        sendJson(res, 200, { now: service.nowIso(), ...service.listNotifications(user.id) });
        return;
      }

      if (pathname === '/api/notifications/read-all' && method === 'POST') {
        const result = service.markAllNotificationsRead(user.id);
        sendJson(res, 200, { now: service.nowIso(), ...result, ...service.listNotifications(user.id) });
        return;
      }

      match = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
      if (match && method === 'POST') {
        const notification = service.markNotificationRead(user.id, decodeSegment(match[1]));
        sendJson(res, 200, { now: service.nowIso(), notification, ...service.listNotifications(user.id) });
        return;
      }

      if (pathname === '/api/activity' && method === 'GET') {
        const activity = service.listActivity(url.searchParams.get('limit') ?? 25);
        sendJson(res, 200, { now: service.nowIso(), activity });
        return;
      }

      // ---- Purchase requisition commands ------------------------------------
      match = pathname.match(/^\/api\/purchase-requisitions\/([^/]+)\/(approve|reject)$/);
      if (match && method === 'POST') {
        const body = await readJson(req);
        const purchaseRequisition =
          match[2] === 'approve'
            ? service.approvePr(user, decodeSegment(match[1]), body.note)
            : service.rejectPr(user, decodeSegment(match[1]), body.note);
        sendJson(res, 200, { now: service.nowIso(), purchase_requisition: purchaseRequisition });
        return;
      }

      match = pathname.match(/^\/api\/purchase-requisitions\/([^/]+)\/receive$/);
      if (match && method === 'POST') {
        const result = service.receivePr(user, decodeSegment(match[1]));
        sendJson(res, 200, { now: service.nowIso(), ...result });
        return;
      }

      throw new AppError(404, 'NOT_FOUND', `No API route for ${method} ${pathname}.`);
    } catch (error) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (error instanceof AppError) {
        const payload = { error: { code: error.code, message: error.message } };
        if (error.details !== undefined) payload.error.details = error.details;
        sendJson(res, error.status, payload);
        return;
      }
      console.error('[unhandled]', error);
      sendJson(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error.' } });
    }
  }

  const server = http.createServer((req, res) => {
    void handle(req, res);
  });

  let closed = false;

  return {
    server,
    db,
    service,
    clock: plantClock,
    listen(port = 8080, host = '0.0.0.0') {
      return new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off('listening', onListening);
          reject(error);
        };
        const onListening = () => {
          server.off('error', onError);
          const address = server.address();
          resolve({ port: address.port, host: address.address });
        };
        server.once('error', onError);
        server.once('listening', onListening);
        server.listen(port, host);
      });
    },
    async close() {
      if (closed) return;
      closed = true;
      if (server.listening) {
        await new Promise((resolve) => {
          server.close(() => resolve());
          server.closeAllConnections?.();
        });
      }
      try {
        db.close();
      } catch {
        // already closed
      }
    },
  };
}
