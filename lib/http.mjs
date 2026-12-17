import { HttpError } from './handler.mjs';
import { AuthError } from './auth.mjs';

export function json(body, status, headers) {
  return Response.json(body, { status: status || 200, headers: Object.assign({ 'cache-control': 'no-store' }, headers || {}) });
}
export function fail(e) {
  if (e instanceof HttpError || e instanceof AuthError) return json({ code: e.code, message: e.message }, e.status);
  console.error(e);
  return json({ code: 'server_error', message: 'เซิร์ฟเวอร์ขัดข้อง ลองใหม่อีกครั้ง' }, 500);
}
/** Same-origin JSON body (CSRF guard), max 4 MB. Returns parsed object or a Response. */
export async function readJson(request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ code: 'bad_origin', message: 'Forbidden' }, 403);
  if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ code: 'bad_request', message: 'JSON only' }, 415);
  try {
    const text = await request.text();
    if (text.length > 4 * 1024 * 1024) return json({ code: 'too_large', message: 'ไฟล์ใหญ่เกินไป' }, 413);
    return JSON.parse(text);
  } catch (e) { return json({ code: 'bad_request', message: 'ข้อมูลไม่ถูกต้อง' }, 400); }
}
