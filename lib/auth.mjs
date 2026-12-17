// Username + password login with server-side sessions (Postgres). No third-party auth service.
import crypto from 'node:crypto';

export const COOKIE = '__Host-drt_session';
export const SESSION_DAYS = 30;
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64, maxmem: 64 * 1024 * 1024 };
const MAX_FAILURES = 10;          // per username …
const FAILURE_WINDOW_MIN = 15;    // … per 15 minutes
export const MIN_PASSWORD = 8;
const MAX_PASSWORD = 200;

export class AuthError extends Error {
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

function scrypt(password, salt, o) {
  return new Promise((resolve, reject) => crypto.scrypt(password, salt, o.keylen, { N: o.N, r: o.r, p: o.p, maxmem: o.maxmem },
    (err, key) => (err ? reject(err) : resolve(key))));
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(String(password), salt, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const key = await scrypt(String(password), Buffer.from(salt, 'base64'), { N: +N, r: +r, p: +p, keylen: expected.length, maxmem: SCRYPT.maxmem });
  return crypto.timingSafeEqual(key, expected);
}

export function checkNewPassword(pw) {
  if (typeof pw !== 'string' || pw.length < MIN_PASSWORD) throw new AuthError(400, 'password_too_short', 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  if (pw.length > MAX_PASSWORD) throw new AuthError(400, 'password_too_long', 'รหัสผ่านยาวเกินไป');
}

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
// A real hash so unknown usernames take as long as known ones.
const DUMMY_HASH = 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$' + Buffer.alloc(64).toString('base64');

/** Verify username/password and open a session. Returns the cookie token. */
export async function login(q, username, password) {
  const uname = String(username || '').trim().toLowerCase();
  if (!uname || typeof password !== 'string' || !password) throw new AuthError(400, 'invalid_credentials', 'username หรือรหัสผ่านไม่ถูกต้อง');
  const fails = await q.query(`SELECT count(*)::int AS n FROM login_failures WHERE username = $1 AND at > now() - make_interval(mins => $2)`, [uname, FAILURE_WINDOW_MIN]);
  if (fails.rows[0].n >= MAX_FAILURES) throw new AuthError(429, 'too_many_attempts', 'ลองผิดหลายครั้งเกินไป');
  const r = await q.query(`SELECT u.user_id, c.password_hash FROM users u JOIN user_credentials c USING (user_id) WHERE u.username = $1`, [uname]);
  const row = r.rows[0];
  const ok = await verifyPassword(password, row ? row.password_hash : DUMMY_HASH);
  if (!row || !ok) {
    await q.query(`INSERT INTO login_failures (username) VALUES ($1)`, [uname]);
    throw new AuthError(401, 'invalid_credentials', 'username หรือรหัสผ่านไม่ถูกต้อง');
  }
  await q.query(`DELETE FROM login_failures WHERE username = $1 OR at < now() - interval '1 day'`, [uname]);
  await q.query(`DELETE FROM sessions WHERE expires_at < now()`);
  const token = crypto.randomBytes(32).toString('base64url');
  await q.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`, [sha256(token), row.user_id, SESSION_DAYS]);
  return token;
}

/** Signed-in staff record for a cookie token, or null. */
export async function sessionUser(q, token) {
  if (!token || typeof token !== 'string' || token.length > 100) return null;
  const r = await q.query(
    `SELECT u.user_id, u.name, u.role, COALESCE(u.username, '') AS username, c.must_change
       FROM sessions s JOIN users u USING (user_id) LEFT JOIN user_credentials c USING (user_id)
      WHERE s.token_hash = $1 AND s.expires_at > now()`, [sha256(token)]);
  return r.rows[0] || null;
}

export async function logout(q, token) {
  if (token) await q.query(`DELETE FROM sessions WHERE token_hash = $1`, [sha256(token)]);
}

/** Change own password (also clears the "must change" flag). Other sessions of the user are closed. */
export async function changeOwnPassword(q, token, current, next) {
  const me = await sessionUser(q, token);
  if (!me) throw new AuthError(401, 'not_signed_in', 'กรุณาเข้าสู่ระบบ');
  checkNewPassword(next);
  const r = await q.query(`SELECT password_hash FROM user_credentials WHERE user_id = $1`, [me.user_id]);
  if (!r.rows[0] || !(await verifyPassword(current, r.rows[0].password_hash))) throw new AuthError(400, 'wrong_current_password', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  if (current === next) throw new AuthError(400, 'same_password', 'รหัสผ่านใหม่ต้องไม่ซ้ำกับรหัสเดิม');
  await q.query(`UPDATE user_credentials SET password_hash = $2, must_change = false, updated_at = now() WHERE user_id = $1`, [me.user_id, await hashPassword(next)]);
  await q.query(`DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2`, [me.user_id, sha256(token)]);
}

/** brand_manager sets a temporary password; the user must change it and is signed out everywhere. */
export async function setTemporaryPassword(q, user_id, password) {
  checkNewPassword(password);
  await q.query(
    `INSERT INTO user_credentials (user_id, password_hash, must_change) VALUES ($1, $2, true)
     ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, must_change = true, updated_at = now()`,
    [user_id, await hashPassword(password)]);
  await q.query(`DELETE FROM sessions WHERE user_id = $1`, [user_id]);
}

export function sessionCookie(token, maxAgeSec) {
  return `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}
export function readToken(request) {
  const raw = request.headers.get('cookie') || '';
  const m = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  return m ? decodeURIComponent(m.slice(COOKIE.length + 1)) : null;
}
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}
