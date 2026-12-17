import { createNeonAuth } from '@neon/auth/next/server';

// Created lazily so `next build` works without secrets.
let auth;
export function getAuth() {
  if (!auth) {
    auth = createNeonAuth({
      baseUrl: process.env.NEON_AUTH_BASE_URL,
      cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET },
    });
  }
  return auth;
}

/** { email, emailVerified, name } of the signed-in user, or null. */
export async function getSessionUser() {
  // Local UI testing only (`next dev`); ignored in production builds such as Vercel.
  if (process.env.NODE_ENV !== 'production' && process.env.DEV_FAKE_SESSION_EMAIL) {
    return { email: process.env.DEV_FAKE_SESSION_EMAIL, emailVerified: true, name: 'Dev User' };
  }
  const { data } = await getAuth().getSession();
  const u = data && data.user;
  return u ? { email: u.email, emailVerified: !!u.emailVerified, name: u.name } : null;
}
