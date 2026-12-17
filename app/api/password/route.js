// POST { current, next } = change own password (required after a temporary password).
import { getPool } from '../../../lib/db.mjs';
import { changeOwnPassword, readToken } from '../../../lib/auth.mjs';
import { json, fail, readJson } from '../../../lib/http.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(request) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  try {
    await changeOwnPassword(getPool(), readToken(request), body.current, body.next);
    return json({ ok: true });
  } catch (e) { return fail(e); }
}
