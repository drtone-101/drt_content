// POST = sign in (username + password) · DELETE = sign out
import { getPool } from '../../../lib/db.mjs';
import { login, logout, readToken, sessionCookie, sameOrigin, SESSION_DAYS } from '../../../lib/auth.mjs';
import { json, fail, readJson } from '../../../lib/http.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  try {
    const token = await login(getPool(), body.username, body.password);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie(token, SESSION_DAYS * 86400) });
  } catch (e) { return fail(e); }
}

export async function DELETE(request) {
  if (!sameOrigin(request)) return json({ code: 'bad_origin', message: 'Forbidden' }, 403);
  try { await logout(getPool(), readToken(request)); } catch (e) { console.error(e); }
  return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
}
