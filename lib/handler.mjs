// Request logic for /api/data, independent of Next.js and of the auth provider (testable with any pg-compatible client).
import ContentHub from '../src/core.js';
import { loadAll, saveDiff } from './repo.mjs';
import { sessionUser, setTemporaryPassword, AuthError } from './auth.mjs';

const { HubError, ROLE, Rules } = ContentHub;

export const OPS = new Set(['createItem', 'updateItem', 'deleteItem', 'transition', 'addFileLink', 'removeFileLink',
  'saveFormat', 'deleteFormat', 'saveUser', 'deleteUser', 'setTarget', 'deleteTarget', 'importJson', 'importCsv']);
const ID_RE = /^(ci|fmt|u)_[a-z0-9]{6,40}$/;
const LOCK_KEY = 7310001; // pg_advisory_xact_lock: one writer at a time (small team, short transactions)

export class HttpError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra || {}; }
}

/** Staff record for the session cookie token; throws 401 / 403 must_change_password. */
export async function resolveActor(q, token, opts = {}) {
  const user = await sessionUser(q, token);
  if (!user) throw new HttpError(401, 'not_signed_in', 'กรุณาเข้าสู่ระบบ');
  if (user.must_change && !opts.allowMustChange) throw new HttpError(403, 'must_change_password', 'กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน');
  return { user_id: user.user_id, name: user.name, role: user.role, username: user.username };
}

/** What a user may see: everything, except login usernames unless they manage settings. */
export function viewFor(db, me) {
  const out = Object.assign({}, db);
  if (!Rules.canManageSettings(me)) out.users = db.users.map((u) => ({ user_id: u.user_id, name: u.name, role: u.role, username: '' }));
  return { me: { user_id: me.user_id, name: me.name, role: me.role, username: me.username || '' }, db: out };
}

export async function handleGet(q, token) {
  const me = await resolveActor(q, token);
  return viewFor(await loadAll(q), me);
}

/** Run one store operation as the signed-in user, atomically. `client` must be a dedicated connection. */
export async function handleOp(client, token, body) {
  const { op, args, ids } = body || {};
  if (!OPS.has(op) && op !== 'setUserPassword') throw new HttpError(400, 'bad_op', 'คำสั่งไม่ถูกต้อง');
  if (!Array.isArray(args) || args.length > 6) throw new HttpError(400, 'bad_args', 'ข้อมูลไม่ถูกต้อง');
  const hintIds = (Array.isArray(ids) ? ids : []).filter((x) => typeof x === 'string' && ID_RE.test(x)).slice(0, 5);

  await client.query('BEGIN');
  try {
    await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
    const me = await resolveActor(client, token);
    const before = await loadAll(client);
    if (op === 'setUserPassword') {
      // Passwords never go through core.js / the browser store.
      const [user_id, password] = args;
      if (!Rules.canManageSettings(me)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
      const target = before.users.find((u) => u.user_id === user_id);
      if (!target) throw new HubError('not_found', 'ไม่พบผู้ใช้');
      if (!target.username) throw new HubError('username_required', 'ตั้ง username ให้ผู้ใช้นี้ก่อน');
      await setTemporaryPassword(client, user_id, password);
      await client.query('COMMIT');
      return viewFor(before, me);
    }
    const store = ContentHub.createStore({
      genId: (prefix) => {
        const hint = hintIds.shift();
        return hint && hint.startsWith(prefix + '_') ? hint : ContentHub.genId(prefix);
      },
    });
    store.loadSnapshot(JSON.parse(JSON.stringify(before)));
    const actor = store.getUser(me.user_id); // role always from the database, never from the browser
    store[op](actor, ...args);
    const after = store.snapshot();
    // Every record needs a stable, non-empty id (guards against malformed imports or clients).
    const badId = (x) => typeof x !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(x);
    if (after.users.some((u) => badId(u.user_id)) || after.formats.some((f) => badId(f.format_id)) ||
        after.content_items.some((i) => badId(i.content_id))) {
      throw new HubError('invalid_id', 'ข้อมูลมีรหัสภายใน (id) ว่างหรือไม่ถูกต้อง');
    }
    // Nobody may remove the last brand_manager login (would lock the team out of Settings).
    if (!after.users.some((u) => u.role === ROLE.BRAND_MANAGER && u.username)) {
      throw new HubError('last_manager', 'ต้องมีผู้จัดการแบรนด์ที่มี username อย่างน้อย 1 คน');
    }
    await saveDiff(client, before, after, { replaceLogs: op === 'importJson' });
    await client.query('COMMIT');
    const meAfter = after.users.find((u) => u.user_id === me.user_id) || me;
    return viewFor(after, meAfter);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    if (e instanceof HubError) throw new HttpError(e.code === 'forbidden' ? 403 : 400, e.code, e.message);
    if (e instanceof AuthError) throw new HttpError(e.status, e.code, e.message);
    if (e && e.code === '23505') throw new HttpError(409, 'conflict', 'ข้อมูลซ้ำกับที่มีอยู่ ลองใหม่อีกครั้ง');
    if (e && (e.code === '23503' || e.code === '23514' || e.code === '22007' || e.code === '22008')) {
      throw new HttpError(400, 'invalid_data', 'ข้อมูลอ้างอิงไม่ครบหรือรูปแบบไม่ถูกต้อง (เช่น ผู้รับผิดชอบ/Format ไม่มีในระบบ)');
    }
    throw e;
  }
}
