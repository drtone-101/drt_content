# DRT Content Hub (`content-hub`)

Internal content-management tool for the DRT Marketing team (Quickwash, Lodon Wash & GO, JetX by Lodon):
6-step status board with two-level approval, posting calendar with in-app overdue / due-in-3-days alerts, per-item file links.

**Deployment Phase 3** (approved by พี/เนย): hosted on Vercel, shared data in Neon Postgres, username + password login (sessions in Postgres).
Roles are enforced on the server. No customer data is stored (staff names and work emails only).

## How it fits together
- `src/` — the web page: `core.js` (enums, business rules, data access — shared by browser and server), `ui.js`, `remote.js` (login screens + store that syncs with the API), `style.css`, `template.html`, `fontface.css` (embedded Prompt font).
- `build.py` → `public/index.html` (single page served at `/`). Run it after editing `src/` and commit the result.
- `app/api/session` — sign in / out. `app/api/password` — change own password. `app/api/data` — GET shared data / POST one operation.
- `lib/handler.mjs` — runs a store operation as the signed-in user inside a transaction; `lib/repo.mjs` — SQL load/diff-save; `lib/auth.mjs` — scrypt passwords, sessions, brute-force limit; `db/schema.sql` — tables.

## Environment variables (Vercel)
| Name | What |
|---|---|
| `DATABASE_URL` | Neon pooled connection string for the least-privilege role `content_hub_app` |

## First admin
Insert the first brand_manager with SQL as the database owner, then set a temporary password (hash with `lib/auth.mjs` `hashPassword`) in `user_credentials` with `must_change = true`. After that, brand_managers add everyone else in Settings → Users.

## Develop & test
- `npm install`
- `node tests/rules.test.js` — business rules (US-01..06, BR-01..13)
- `node tests/server.test.mjs` — login + API + SQL (PGlite in-process Postgres)
- `npx next build`

See `CHANGELOG.md` for data-model notes and open interpretations.
