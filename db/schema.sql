-- DRT Content Hub — Phase 3 schema (PRD §11 data model). Changes → CHANGELOG.md.
-- FKs are DEFERRABLE so a write batch can be applied in any order inside one transaction.

CREATE TABLE IF NOT EXISTS brands (
  brand_id text PRIMARY KEY CHECK (brand_id IN ('qw', 'wag', 'jetx_moto')),
  name     text NOT NULL
);
INSERT INTO brands (brand_id, name) VALUES
  ('qw', 'Quickwash'), ('wag', 'Lodon Wash & GO'), ('jetx_moto', 'JetX by Lodon')
ON CONFLICT (brand_id) DO NOTHING;

-- Staff only (PDPA-minimal). `email` links a staff record to a Neon Auth login.
CREATE TABLE IF NOT EXISTS users (
  user_id text PRIMARY KEY,
  name    text NOT NULL,
  role    text NOT NULL CHECK (role IN ('mkt_creator', 'mkt_head', 'brand_manager', 'viewer')),
  email   text CHECK (email IS NULL OR email = lower(email))
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_key ON users (email) WHERE email IS NOT NULL;

CREATE TABLE IF NOT EXISTS formats (
  format_id text PRIMARY KEY,
  name      text NOT NULL
);

CREATE TABLE IF NOT EXISTS content_items (
  content_id     text PRIMARY KEY,
  title          text NOT NULL,
  brand_id       text NOT NULL REFERENCES brands DEFERRABLE INITIALLY DEFERRED,
  platform       text NOT NULL CHECK (platform IN ('facebook', 'tiktok', 'instagram')),
  format_id      text NOT NULL REFERENCES formats DEFERRABLE INITIALLY DEFERRED,
  assignee_id    text NOT NULL REFERENCES users DEFERRABLE INITIALLY DEFERRED,
  due_date       date NOT NULL,
  status         text NOT NULL CHECK (status IN ('idea', 'in_progress', 'head_review', 'manager_review', 'approved', 'posted')),
  file_links     jsonb NOT NULL DEFAULT '[]'::jsonb,  -- file_link[]: {url, label, added_by, added_at}
  caption        text NOT NULL DEFAULT '',
  revision_count integer NOT NULL DEFAULT 0 CHECK (revision_count >= 0),
  reply_note     text NOT NULL DEFAULT '',
  posted_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- Append-only history (NFR-08, BR-13). log_id is storage-only (keeps order).
CREATE TABLE IF NOT EXISTS status_logs (
  log_id      bigserial PRIMARY KEY,
  content_id  text NOT NULL,
  from_status text,
  to_status   text NOT NULL,
  by_user_id  text NOT NULL,
  at          timestamptz NOT NULL,
  note        text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS status_logs_content_idx ON status_logs (content_id);

CREATE TABLE IF NOT EXISTS monthly_targets (
  brand_id     text NOT NULL REFERENCES brands DEFERRABLE INITIALLY DEFERRED,
  format_id    text NOT NULL REFERENCES formats ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  month        text NOT NULL CHECK (month ~ '^\d{4}-\d{2}$'),
  target_count integer NOT NULL CHECK (target_count >= 0),
  PRIMARY KEY (brand_id, format_id, month)
);
