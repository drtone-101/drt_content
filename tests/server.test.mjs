// Server-side tests: real SQL schema (PGlite, in-process Postgres) + /api/data logic.
// Run: node tests/server.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { handleGet, handleOp, HttpError } from '../lib/handler.mjs';

const db = new PGlite({ parsers: { 1082: (v) => v, 1184: (v) => new Date(v).toISOString(), 20: (v) => Number(v) } });
await db.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const client = { query: (sql, params) => db.query(sql, params) };
const BOOT = ['boss@drt.test'];
const S = (email, verified = true, name = 'x') => ({ email, emailVerified: verified, name });
const op = (who, o, ...args) => handleOp(client, who, { op: o, args }, BOOT);
const code = async (p, c) => { try { await p; } catch (e) { assert.equal(e.code, c, e.message); return e; } assert.fail('expected ' + c); };

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', e.stack); } }

const boss = S('Boss@DRT.test', true, 'บอส');
let creatorId, headId, viewerId, fmt;

await t('unauthenticated → 401; unverified → 403 email_not_verified; unknown email → 403 not_registered', async () => {
  const e1 = await code(handleGet(client, null, BOOT), 'not_signed_in'); assert.equal(e1.status, 401);
  await code(handleGet(client, S('boss@drt.test', false), BOOT), 'email_not_verified');
  const e3 = await code(handleGet(client, S('stranger@x.test'), BOOT), 'not_registered'); assert.equal(e3.extra.email, 'stranger@x.test');
});
await t('bootstrap email becomes brand_manager on first verified sign-in (once)', async () => {
  const r = await handleGet(client, boss, BOOT); assert.equal(r.me.role, 'brand_manager'); assert.equal(r.me.email, 'boss@drt.test');
  await handleGet(client, boss, BOOT);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM users')).rows[0].n, 1);
});
await t('manager adds format + staff with emails; stored in Postgres', async () => {
  let r = await op(boss, 'saveFormat', null, 'Reels');
  fmt = r.db.formats[0].format_id;
  r = await op(boss, 'saveUser', null, 'ครีเอเตอร์', 'mkt_creator', 'c@drt.test');
  r = await op(boss, 'saveUser', null, 'หัวหน้า', 'mkt_head', 'h@drt.test');
  r = await op(boss, 'saveUser', null, 'ดูอย่างเดียว', 'viewer', 'v@drt.test');
  creatorId = r.db.users.find((u) => u.email === 'c@drt.test').user_id;
  headId = r.db.users.find((u) => u.email === 'h@drt.test').user_id;
  viewerId = r.db.users.find((u) => u.email === 'v@drt.test').user_id;
  assert.equal((await db.query("SELECT role FROM users WHERE email='h@drt.test'")).rows[0].role, 'mkt_head');
});
await t('non-managers do not receive staff emails', async () => {
  const r = await handleGet(client, S('c@drt.test'), BOOT);
  assert.ok(r.db.users.every((u) => u.email === ''));
  assert.equal(r.me.role, 'mkt_creator');
});
let itemId;
await t('US-01 via server: creator creates (client id reused) and submits', async () => {
  const r = await handleOp(client, S('c@drt.test'), { op: 'createItem', ids: ['ci_clientgen01'], args: [{ title: 'โพสต์ 1', brand_id: 'qw', platform: 'tiktok', format_id: fmt, due_date: '2026-12-20', assignee_id: headId }] }, BOOT);
  itemId = 'ci_clientgen01';
  const it = r.db.content_items.find((i) => i.content_id === itemId);
  assert.ok(it); assert.equal(it.assignee_id, creatorId, 'creator always owns own item');
  await op(S('c@drt.test'), 'transition', itemId, 'start');
  const r2 = await op(S('c@drt.test'), 'transition', itemId, 'submit');
  assert.equal(r2.db.content_items[0].status, 'head_review');
  assert.equal((await db.query('SELECT status FROM content_items WHERE content_id=$1', [itemId])).rows[0].status, 'head_review');
});
await t('roles enforced server-side: creator cannot approve; viewer cannot write; only manager deletes', async () => {
  const e = await code(op(S('c@drt.test'), 'transition', itemId, 'head_pass'), 'forbidden'); assert.equal(e.status, 403);
  await code(op(S('v@drt.test'), 'saveFormat', null, 'hack'), 'forbidden');
  await code(op(S('h@drt.test'), 'deleteItem', itemId), 'forbidden');
  await code(op(S('c@drt.test'), 'saveUser', creatorId, 'me', 'brand_manager', 'c@drt.test'), 'forbidden');
});
await t('US-02 via server: revise needs note; +1 revision; status_log persisted in order', async () => {
  await code(op(S('h@drt.test'), 'transition', itemId, 'revise', '  '), 'note_required');
  const r = await op(S('h@drt.test'), 'transition', itemId, 'revise', 'แก้ภาพ');
  const it = r.db.content_items[0]; assert.equal(it.status, 'in_progress'); assert.equal(it.revision_count, 1);
  const logs = (await db.query('SELECT to_status, note FROM status_logs WHERE content_id=$1 ORDER BY log_id', [itemId])).rows;
  assert.deepEqual(logs.map((l) => l.to_status), ['idea', 'in_progress', 'head_review', 'in_progress']);
  assert.equal(logs[3].note, 'แก้ภาพ');
});
await t('file links stored as jsonb; invalid URL rejected', async () => {
  await code(op(S('c@drt.test'), 'addFileLink', itemId, 'drive.google.com/x', 'x'), 'url_invalid');
  const r = await op(S('c@drt.test'), 'addFileLink', itemId, 'https://drive.google.com/x', 'Artwork');
  assert.equal(r.db.content_items[0].file_links[0].url, 'https://drive.google.com/x');
  const row = (await db.query('SELECT file_links FROM content_items WHERE content_id=$1', [itemId])).rows[0];
  assert.equal(row.file_links[0].label, 'Artwork');
});
await t('cannot remove the last brand_manager login; cannot change own email', async () => {
  const bossId = (await db.query("SELECT user_id FROM users WHERE email='boss@drt.test'")).rows[0].user_id;
  await code(op(boss, 'saveUser', bossId, 'บอส', 'mkt_head', 'boss@drt.test'), 'self');
  await code(op(boss, 'saveUser', bossId, 'บอส', 'brand_manager', 'other@drt.test'), 'self');
});
await t('JSON import (manager) replaces data, keeps login emails, rolls back on bad references', async () => {
  const before = (await handleGet(client, boss, BOOT)).db;
  const v1 = JSON.parse(JSON.stringify(before)); v1.users.forEach((u) => delete u.email);
  v1.content_items[0].title = 'จากไฟล์ v1';
  const r = await op(boss, 'importJson', JSON.stringify(v1));
  assert.equal(r.db.content_items[0].title, 'จากไฟล์ v1');
  assert.equal(r.db.users.find((u) => u.user_id === creatorId).email, 'c@drt.test');
  const bad = JSON.parse(JSON.stringify(v1)); bad.content_items[0].assignee_id = 'u_ghost'; bad.content_items[0].title = 'bad';
  await code(op(boss, 'importJson', JSON.stringify(bad)), 'invalid_data');
  assert.equal((await db.query('SELECT title FROM content_items')).rows[0].title, 'จากไฟล์ v1', 'rolled back');
  await code(op(S('c@drt.test'), 'importJson', JSON.stringify(v1)), 'forbidden');
});
await t('manager deletes item; unknown op rejected', async () => {
  await code(handleOp(client, boss, { op: 'reset', args: [] }, BOOT), 'bad_op');
  const r = await op(boss, 'deleteItem', itemId); assert.equal(r.db.content_items.length, 0);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM content_items')).rows[0].n, 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
