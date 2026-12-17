// Shared data API. GET = everything the signed-in user may see; POST = one store operation.
import { getPool } from '../../../lib/db.mjs';
import { readToken } from '../../../lib/auth.mjs';
import { handleGet, handleOp } from '../../../lib/handler.mjs';
import { json, fail, readJson } from '../../../lib/http.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request) {
  try { return json(await handleGet(getPool(), readToken(request))); }
  catch (e) { return fail(e); }
}

export async function POST(request) {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  let client;
  try {
    client = await getPool().connect();
    return json(await handleOp(client, readToken(request), body));
  } catch (e) { return fail(e); }
  finally { if (client) client.release(); }
}
