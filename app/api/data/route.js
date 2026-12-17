// Shared data API. GET = everything the signed-in user may see; POST = one store operation.
import { getPool } from '../../../lib/db.mjs';
import { getSessionUser } from '../../../lib/auth.mjs';
import { handleGet, handleOp, HttpError, parseBootstrap } from '../../../lib/handler.mjs';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const MAX_BODY = 4 * 1024 * 1024;

function json(body, status) {
  return Response.json(body, { status: status || 200, headers: { 'cache-control': 'no-store' } });
}
function fail(e) {
  if (e instanceof HttpError) return json(Object.assign({ code: e.code, message: e.message }, e.extra), e.status);
  console.error(e);
  return json({ code: 'server_error', message: 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง' }, 500);
}
const bootstrap = () => parseBootstrap(process.env.BOOTSTRAP_ADMIN_EMAILS);

export async function GET() {
  try {
    const user = await getSessionUser();
    return json(await handleGet(getPool(), user, bootstrap()));
  } catch (e) { return fail(e); }
}

export async function POST(request) {
  // CSRF: only accept same-origin JSON requests.
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ code: 'bad_origin', message: 'Forbidden' }, 403);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ code: 'bad_request', message: 'JSON only' }, 415);
  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ code: 'too_large', message: 'ไฟล์ใหญ่เกินไป' }, 413);
    body = JSON.parse(text);
  } catch (e) { return json({ code: 'bad_request', message: 'ข้อมูลไม่ถูกต้อง' }, 400); }
  let client;
  try {
    const user = await getSessionUser();
    if (!user) throw new HttpError(401, 'not_signed_in', 'กรุณาเข้าสู่ระบบ');
    client = await getPool().connect();
    return json(await handleOp(client, user, body, bootstrap()));
  } catch (e) { return fail(e); }
  finally { if (client) client.release(); }
}
