# Changelog — DRT Content Hub (`content-hub`)

## [2.0.0] — 2026-12-17 (Deployment Phase 3, approved by พี/เนย)
### Added
- Shared data in **Neon Postgres** (`db/schema.sql`): tables `brands`, `users`, `formats`, `content_items`, `status_logs`, `monthly_targets` (PRD §11). Whole team sees one board; data no longer lives in localStorage.
- **Real login with username + password** (user's choice 2026-12-17, replaces an email/Neon Auth draft): passwords hashed with scrypt, server-side sessions in Postgres (HttpOnly Secure cookie, 30 days), 10 failed logins per username per 15 min → blocked.
  - brand_manager creates staff with username + temporary password and can reset passwords ("ตั้งรหัสใหม่"); a temporary password must be changed at first login; reset signs the user out everywhere.
  - Everyone can change their own password (header button).
- **Server-side permissions**: every write goes to `POST /api/data`, which re-runs the same `core.js` rules (BR-01..BR-13) with the signed-in user as actor; role is read from the database, never from the browser. One writer at a time (advisory lock) inside a transaction. The app's DB role can read/write data only (no DDL).
- Next.js app for Vercel (`app/api/session`, `app/api/password`, `app/api/data`, `lib/*`); the UI is still the single HTML page (`public/index.html`, built by `build.py`).
- Tests: `tests/server.test.mjs` (14 checks: login, temp-password flow, brute-force limit, role enforcement through the API, persistence, rollback) on an in-process Postgres (PGlite).

### Changed
- Role switcher removed (NFR-06/FR-07 superseded): the header shows the signed-in user, role, change-password and sign-out.
- Import JSON/CSV is **brand_manager only** (it overwrites shared data). JSON import keeps existing usernames so nobody is locked out.
- Sample seed data is no longer loaded in the app (moved to `tests/seed.js`); production starts empty.
- `content-hub.html` at the repo root is replaced by `public/index.html` (served at `/`).

### Data model notes (vs PRD §11) — approved by user 2026-12-17
- `user.username` (new, optional, lower-case `a-z 0-9 . _ -`, 3-32 chars, unique): the login name. No username = cannot log in.
- Login data lives in server-only tables `user_credentials`, `sessions`, `login_failures` (not part of the PRD model, never sent to the browser).
- `content_item.file_links[]` is stored as `jsonb` in `content_items.file_links`; `status_logs.log_id` is a storage-only ordering key.
- Usernames are visible only to brand_manager (others get `username: ''`).
- Guards: a user cannot change their own role or username; the last brand_manager with a username cannot be removed.
- No email is stored, so there is no self-service "forgot password": a brand_manager resets it.

## [1.0.0] — 2026-12-17
### Added (P0, Deployment Phase 1)
- Single-file app `content-hub.html` (HTML/CSS/JS, no external calls; Prompt font embedded as base64).
- Status board (6 columns, FR-01), two-level approval and role-based actions (BR-01..BR-06, BR-10, BR-11).
- Revise flow with mandatory note + `revision_count` (BR-06, US-02).
- Monthly posting calendar with brand / platform filters (FR-04, US-04).
- In-app alert bar: overdue + due within 3 days (BR-07, BR-08, US-03); overdue cards in red with text label.
- File links per item, unlimited, http(s) only (BR-12, US-05).
- Role switcher (pick a staff user; role comes from the user) — not real login (NFR-06).
- Settings (brand_manager only): formats, users, monthly targets.
- Export/Import JSON (full DB, replace) and CSV (content_items, upsert by `content_id`); per-browser data warning.
- `status_log` history incl. due_date change after approval (BR-13).
- Tests: `tests/rules.test.js` (25 checks covering US-01..06, BR-01..13, export/import).

### Data model notes (vs PRD §11)
- No field changes to `content_item`, `brand`, `format`, `user`, `file_link`, `status_log`, `monthly_target`.
- Storage envelope adds `schema_version` (=1) at the top level of the saved/exported JSON.
- BR-13 entries use `from_status` = `to_status` = current status, with the change in `note`.
- CSV `file_links` column is serialized as `label | url ; label | url`.

### Interpretations to confirm (not in PRD)
- `mkt_head` and `brand_manager` can edit fields of any item; `mkt_creator` only own items (BR-01). Creator cannot reassign.
- Creators, heads and managers can create items; a creator's new item is always assigned to themselves.
- WAG chip = `#FFC800` background with `#F58220` left accent, black text.
- Sample staff names and format names are placeholders (OQ-03). No monthly targets seeded.
