# DRT Content Hub (`content-hub`)

Internal content-management tool for the DRT Marketing team (Quickwash, Lodon Wash & GO, JetX by Lodon):
6-step status board with two-level approval, posting calendar with in-app overdue / due-in-3-days alerts, per-item file links.

**Deployment Phase 1:** a single static HTML file that runs locally. Data lives in the browser's localStorage (per browser, not shared). Use Export/Import (JSON/CSV) for backup.
No backend, login, real notifications or file upload — those need Phase 3 approval.

## Use
Open `content-hub.html` in Chrome/Edge (desktop).

## Develop
- Sources: `src/` (`core.js` = enums, business rules, data access; `ui.js` = UI; `seed.js` = sample data; `style.css`; `template.html`; `fontface.css` = embedded Prompt font)
- Build the single file: `python3 build.py` → `content-hub.html`
- Tests (US-01..06, BR-01..13): `node tests/rules.test.js content-hub.html`
- UI smoke test (needs Playwright + Chrome): `node tests/smoke.js $PWD/content-hub.html /tmp/shots`

See `CHANGELOG.md` for data-model notes and open interpretations.
