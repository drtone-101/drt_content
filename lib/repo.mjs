// Database access for the shared store. The whole data set is small (one MKT team, hundreds of items —
// NFR-03), so each request loads it, runs the same core.js rules the browser runs, and writes back the diff.

const KEYED = [
  { table: 'users', key: ['user_id'], cols: ['user_id', 'name', 'role', 'email'] },
  { table: 'formats', key: ['format_id'], cols: ['format_id', 'name'] },
  {
    table: 'content_items', key: ['content_id'],
    cols: ['content_id', 'title', 'brand_id', 'platform', 'format_id', 'assignee_id', 'due_date', 'status',
      'file_links', 'caption', 'revision_count', 'reply_note', 'posted_at', 'created_at'],
  },
  { table: 'monthly_targets', key: ['brand_id', 'format_id', 'month'], cols: ['brand_id', 'format_id', 'month', 'target_count'] },
];
const DB_KEY = { users: 'users', formats: 'formats', content_items: 'content_items', monthly_targets: 'monthly_targets' };
const LOG_COLS = ['content_id', 'from_status', 'to_status', 'by_user_id', 'at', 'note'];

export async function loadAll(q) {
  const [users, formats, items, logs, targets] = await Promise.all([
    q.query(`SELECT user_id, name, role, COALESCE(email, '') AS email FROM users ORDER BY name, user_id`),
    q.query(`SELECT format_id, name FROM formats ORDER BY name, format_id`),
    q.query(`SELECT content_id, title, brand_id, platform, format_id, assignee_id, due_date, status, file_links,
                    caption, revision_count, reply_note, posted_at, created_at FROM content_items ORDER BY created_at, content_id`),
    q.query(`SELECT ${LOG_COLS.join(', ')} FROM status_logs ORDER BY log_id`),
    q.query(`SELECT brand_id, format_id, month, target_count FROM monthly_targets ORDER BY month, brand_id, format_id`),
  ]);
  return {
    schema_version: 1,
    brands: [],
    users: users.rows,
    formats: formats.rows,
    content_items: items.rows,
    status_logs: logs.rows,
    monthly_targets: targets.rows,
  };
}

function toDbValue(table, col, v) {
  if (table === 'content_items' && col === 'file_links') return JSON.stringify(v || []);
  if (table === 'users' && col === 'email') return v ? String(v) : null;
  if (v === undefined) return null;
  return v;
}

const keyOf = (spec, row) => spec.key.map((k) => String(row[k])).join('\u0000');
const same = (spec, a, b) => spec.cols.every((c) => JSON.stringify(a[c] ?? null) === JSON.stringify(b[c] ?? null));

/** Write `after` over `before` inside the caller's transaction. Returns number of changed rows. */
export async function saveDiff(q, before, after, opts = {}) {
  let changed = 0;
  for (const spec of KEYED) {
    const b = new Map(before[DB_KEY[spec.table]].map((r) => [keyOf(spec, r), r]));
    const a = new Map(after[DB_KEY[spec.table]].map((r) => [keyOf(spec, r), r]));
    for (const [k, row] of b) {
      if (!a.has(k)) {
        const where = spec.key.map((c, i) => `${c} = $${i + 1}`).join(' AND ');
        await q.query(`DELETE FROM ${spec.table} WHERE ${where}`, spec.key.map((c) => row[c]));
        changed++;
      }
    }
    for (const [k, row] of a) {
      const prev = b.get(k);
      if (prev && same(spec, prev, row)) continue;
      const vals = spec.cols.map((c) => toDbValue(spec.table, c, row[c]));
      const ph = spec.cols.map((c, i) => (spec.table === 'content_items' && c === 'file_links' ? `$${i + 1}::jsonb` : `$${i + 1}`));
      const upd = spec.cols.filter((c) => !spec.key.includes(c)).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
      await q.query(
        `INSERT INTO ${spec.table} (${spec.cols.join(', ')}) VALUES (${ph.join(', ')})
         ON CONFLICT (${spec.key.join(', ')}) DO UPDATE SET ${upd}`, vals);
      changed++;
    }
  }
  // status_logs: append-only, except a full JSON import which replaces history.
  const bl = before.status_logs, al = after.status_logs;
  const isPrefix = bl.length <= al.length && bl.every((l, i) => JSON.stringify(l) === JSON.stringify(al[i]));
  let toInsert = al.slice(bl.length);
  if (opts.replaceLogs || !isPrefix) {
    await q.query('DELETE FROM status_logs');
    toInsert = al;
  }
  for (const l of toInsert) {
    await q.query(`INSERT INTO status_logs (${LOG_COLS.join(', ')}) VALUES ($1, $2, $3, $4, $5, $6)`,
      LOG_COLS.map((c) => (c === 'note' ? l[c] || '' : l[c] ?? null)));
    changed++;
  }
  return changed;
}

/** Staff record for a verified login email; creates the first brand_manager from BOOTSTRAP_ADMIN_EMAILS. */
export async function findOrBootstrapUser(q, email, displayName, bootstrapEmails) {
  const found = await q.query(`SELECT user_id, name, role, COALESCE(email, '') AS email FROM users WHERE email = $1`, [email]);
  if (found.rows[0]) return found.rows[0];
  if (!bootstrapEmails.includes(email)) return null;
  const user_id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const ins = await q.query(
    `INSERT INTO users (user_id, name, role, email) VALUES ($1, $2, 'brand_manager', $3)
     ON CONFLICT (email) WHERE email IS NOT NULL DO NOTHING
     RETURNING user_id, name, role, email`, [user_id, displayName || email, email]);
  if (ins.rows[0]) return ins.rows[0];
  const again = await q.query(`SELECT user_id, name, role, email FROM users WHERE email = $1`, [email]);
  return again.rows[0] || null;
}
