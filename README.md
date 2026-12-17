# DRT Content Hub (`content-hub`)

Internal content-management tool for the DRT Marketing team (Quickwash, Lodon Wash & GO, JetX by Lodon):
6-step status board with two-level approval, posting calendar with in-app overdue / due-in-3-days alerts, per-item file links.

**Deployment Phase 3** (approved by พี/เนย): hosted on Vercel, shared data in Neon Postgres, login with Neon Auth.
Roles are enforced on the server. No customer data is stored (staff names and work emails only).

## How it fits together
- `src/` — the web page: `core.js` (enums, business rules, data access — shared by browser and server), `ui.js`, `remote.js` (login screens + store that syncs with the API), `style.css`, `template.html`, `fontface.css` (embedded Prompt font).
- `build.py` → `public/index.html` (single page served at `/`). Run it after editing `src/` and commit the result.
- `app/api/auth/[...path]` — same-origin proxy to Neon Auth. `app/api/data` — GET shared data / POST one operation.
- `lib/handler.mjs` — runs a store operation as the signed-in user inside a transaction; `lib/repo.mjs` — SQL load/diff-save; `db/schema.sql` — tables.

## Environment variables (Vercel)
| Name | What |
|---|---|
| `DATABASE_URL` | Neon pooled connection string for the least-privilege role `content_hub_app` |
| `NEON_AUTH_BASE_URL` | Neon Auth URL of the branch |
| `NEON_AUTH_COOKIE_SECRET` | random 32+ chars (`openssl rand -base64 32`) |
| `BOOTSTRAP_ADMIN_EMAILS` | comma-separated emails that become brand_manager on first verified sign-in |

## Develop & test
- `npm install`
- `node tests/rules.test.js` — business rules (US-01..06, BR-01..13)
- `node tests/server.test.mjs` — API + SQL (PGlite in-process Postgres)
- `npx next build`

See `CHANGELOG.md` for data-model notes and open interpretations.
