// Same-origin proxy to Neon Auth (sign-up, sign-in, email OTP, sign-out, session).
import { getAuth } from '../../../../lib/auth.mjs';

export const dynamic = 'force-dynamic';
const h = (m) => (req, ctx) => getAuth().handler()[m](req, ctx);
export const GET = h('GET');
export const POST = h('POST');
export const PUT = h('PUT');
export const DELETE = h('DELETE');
export const PATCH = h('PATCH');
