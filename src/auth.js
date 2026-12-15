import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const SESSION_COOKIE = 'q6_session';

export function hashPin(pin, salt) {
  return scryptSync(String(pin), salt, 32).toString('hex');
}

export function makePinRecord(pin) {
  const salt = randomBytes(16).toString('hex');
  return { salt, pin_hash: hashPin(pin, salt) };
}

export function verifyPin(pin, salt, expectedHex) {
  if (typeof pin !== 'string') return false;
  const expected = Buffer.from(expectedHex, 'hex');
  const actual = Buffer.from(hashPin(pin, salt), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/**
 * PINs are unique across the four sample users, so the shop-floor login is just
 * a PIN keypad. Returns a safe user object (never salt/hash) or null.
 */
export function authenticatePin(db, pin) {
  if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) return null;
  const users = db.prepare('SELECT id, name, role, salt, pin_hash FROM users ORDER BY id').all();
  for (const user of users) {
    if (verifyPin(pin, user.salt, user.pin_hash)) {
      return { id: user.id, name: user.name, role: user.role };
    }
  }
  return null;
}

export function createSession(db, userId, nowMs, ttlMs = 12 * 60 * 60 * 1000) {
  const token = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttlMs).toISOString();

  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(createdAt);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, createdAt, expiresAt);

  return { token, expiresAt };
}

export function getSessionUser(db, token, nowMs) {
  if (!token || typeof token !== 'string') return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.name, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);
  if (!row) return null;
  if (row.expires_at <= new Date(nowMs).toISOString()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { id: row.id, name: row.name, role: row.role };
}

export function deleteSession(db, token) {
  if (!token || typeof token !== 'string') return;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}
