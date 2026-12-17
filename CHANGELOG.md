# Changelog — DRT Content Hub (`content-hub`)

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
