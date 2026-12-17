// Server-side tests: real SQL schema (PGlite, in-process Postgres) + /api/data logic.
// Run: node tests/server.test.mjs
import assert from 'node:assert';
import fs from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { handleGet, handleOp } from '../lib/handler.mjs';
import { login, setTemporaryPassword, changeOwnPassword, sessionUser, logout, hashPassword, verifyPassword } from '../lib/auth.mjs';

const db = new PGlite({ parsers: { 1082: (v) => v, 1184: (v) => new Date(v).toISOString(), 20: (v) => Number(v) } });
await db.exec(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const client = { query: (sql, params) => db.query(sql, params) };
const op = (tok, o, ...args) => handleOp(client, tok, { op: o, args });
const code = async (p, c) => { try { await p; } catch (e) { assert.equal(e.code, c, e.message); return e; } assert.fail('expected ' + c); };

let pass = 0, fail = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', e.stack); } }

// First brand_manager is created directly in SQL (same as production setup).
await db.query(`INSERT INTO users (user_id, name, role, username) VALUES ('u_boss', 'บอส', 'brand_manager', 'boss')`);
await setTemporaryPassword(client, 'u_boss', 'Temp-Pass-123');
let boss, creator, head, viewer, fmt, creatorId, headId, itemId;
const tok = async (u, p) => login(client, u, p);

await t('password hashing: scrypt, verify ok / wrong', async () => {
  const h = await hashPassword('abcdefgh'); assert.match(h, /^scrypt\$/);
  assert.equal(await verifyPassword('abcdefgh', h), true); assert.equal(await verifyPassword('abcdefgx', h), false);
});
await t('no session → 401; wrong password → invalid_credentials; unknown user same error', async () => {
  const e = await code(handleGet(client, null), 'not_signed_in'); assert.equal(e.status, 401);
  await code(handleGet(client, 'forged-token'), 'not_signed_in');
  await code(tok('boss', 'nope-nope'), 'invalid_credentials');
  await code(tok('ghost', 'whatever1'), 'invalid_credentials');
});
await t('temporary password: must change before using data; change clears it', async () => {
  boss = await tok('BOSS', 'Temp-Pass-123');
  await code(handleGet(client, boss), 'must_change_password');
  await code(changeOwnPassword(client, boss, 'wrong', 'NewBossPass1'), 'wrong_current_password');
  await code(changeOwnPassword(client, boss, 'Temp-Pass-123', 'short'), 'password_too_short');
  await changeOwnPassword(client, boss, 'Temp-Pass-123', 'NewBossPass1');
  const r = await handleGet(client, boss); assert.equal(r.me.role, 'brand_manager'); assert.equal(r.me.username, 'boss');
});
await t('manager adds format + staff (username + temp password); stored in Postgres', async () => {
  let r = await op(boss, 'saveFormat', null, 'Reels'); fmt = r.db.formats[0].format_id;
  await op(boss, 'saveUser', null, 'ครีเอเตอร์', 'mkt_creator', 'creator');
  await op(boss, 'saveUser', null, 'หัวหน้า', 'mkt_head', 'head');
  r = await op(boss, 'saveUser', null, 'ดูอย่างเดียว', 'viewer', 'viewer');
  creatorId = r.db.users.find((u) => u.username === 'creator').user_id;
  headId = r.db.users.find((u) => u.username === 'head').user_id;
  for (const [u, id] of [['creator', creatorId], ['head', headId], ['viewer', r.db.users.find((x) => x.username === 'viewer').user_id]]) {
    await op(boss, 'setUserPassword', id, 'Temp-' + u + '-1');
    const t1 = await tok(u, 'Temp-' + u + '-1'); await changeOwnPassword(client, t1, 'Temp-' + u + '-1', 'Real-' + u + '-1');
  }
  creator = await tok('creator', 'Real-creator-1'); head = await tok('head', 'Real-head-1'); viewer = await tok('viewer', 'Real-viewer-1');
  assert.equal((await db.query("SELECT role FROM users WHERE username='head'")).rows[0].role, 'mkt_head');
  const cred = (await db.query("SELECT password_hash FROM user_credentials WHERE user_id=$1", [creatorId])).rows[0].password_hash;
  assert.ok(!cred.includes('Real-creator-1'));
});
await t('only manager sets passwords; passwords never returned by the API', async () => {
  await code(op(creator, 'setUserPassword', headId, 'hijack-123'), 'forbidden');
  const r = await handleGet(client, boss);
  assert.ok(!JSON.stringify(r).includes('scrypt'));
});
await t('non-managers do not receive usernames', async () => {
  const r = await handleGet(client, creator);
  assert.ok(r.db.users.every((u) => u.username === '')); assert.equal(r.me.role, 'mkt_creator');
});
await t('US-01 via server: creator creates (client id reused) and submits', async () => {
  const r = await handleOp(client, creator, { op: 'createItem', ids: ['ci_clientgen01'], args: [{ title: 'โพสต์ 1', brand_id: 'qw', platform: 'tiktok', format_id: fmt, due_date: '2026-12-20', assignee_id: headId }] });
  itemId = 'ci_clientgen01';
  const it = r.db.content_items.find((i) => i.content_id === itemId);
  assert.ok(it); assert.equal(it.assignee_id, creatorId, 'creator always owns own item');
  await op(creator, 'transition', itemId, 'start');
  const r2 = await op(creator, 'transition', itemId, 'submit');
  assert.equal(r2.db.content_items[0].status, 'head_review');
  assert.equal((await db.query('SELECT status FROM content_items WHERE content_id=$1', [itemId])).rows[0].status, 'head_review');
});
await t('roles enforced server-side: creator cannot approve; viewer cannot write; only manager deletes', async () => {
  const e = await code(op(creator, 'transition', itemId, 'head_pass'), 'forbidden'); assert.equal(e.status, 403);
  await code(op(viewer, 'saveFormat', null, 'hack'), 'forbidden');
  await code(op(head, 'deleteItem', itemId), 'forbidden');
  await code(op(creator, 'saveUser', creatorId, 'me', 'brand_manager', 'creator'), 'forbidden');
});
await t('US-02 via server: revise needs note; +1 revision; status_log persisted in order', async () => {
  await code(op(head, 'transition', itemId, 'revise', '  '), 'note_required');
  const r = await op(head, 'transition', itemId, 'revise', 'แก้ภาพ');
  const it = r.db.content_items[0]; assert.equal(it.status, 'in_progress'); assert.equal(it.revision_count, 1);
  const logs = (await db.query('SELECT to_status, note FROM status_logs WHERE content_id=$1 ORDER BY log_id', [itemId])).rows;
  assert.deepEqual(logs.map((l) => l.to_status), ['idea', 'in_progress', 'head_review', 'in_progress']);
  assert.equal(logs[3].note, 'แก้ภาพ');
});
await t('file links stored as jsonb; invalid URL rejected', async () => {
  await code(op(creator, 'addFileLink', itemId, 'drive.google.com/x', 'x'), 'url_invalid');
  const r = await op(creator, 'addFileLink', itemId, 'https://drive.google.com/x', 'Artwork');
  assert.equal(r.db.content_items[0].file_links[0].url, 'https://drive.google.com/x');
});
await t('reset password signs the user out everywhere; brute force is limited', async () => {
  await op(boss, 'setUserPassword', headId, 'Reset-head-1');
  assert.equal(await sessionUser(client, head), null);
  for (let i = 0; i < 10; i++) await code(tok('viewer', 'bad-guess-' + i), 'invalid_credentials');
  const e = await code(tok('viewer', 'Real-viewer-1'), 'too_many_attempts'); assert.equal(e.status, 429);
});
await t('cannot demote self / change own username; logout ends session', async () => {
  await code(op(boss, 'saveUser', 'u_boss', 'บอส', 'mkt_head', 'boss'), 'self');
  await code(op(boss, 'saveUser', 'u_boss', 'บอส', 'brand_manager', 'boss2'), 'self');
  const t2 = await tok('boss', 'NewBossPass1'); await logout(client, t2); assert.equal(await sessionUser(client, t2), null);
});
await t('JSON import (manager) replaces data, keeps usernames, rolls back on bad references', async () => {
  const before = (await handleGet(client, boss)).db;
  const v1 = JSON.parse(JSON.stringify(before)); v1.users.forEach((u) => delete u.username);
  v1.content_items[0].title = 'จากไฟล์ v1';
  const r = await op(boss, 'importJson', JSON.stringify(v1));
  assert.equal(r.db.content_items[0].title, 'จากไฟล์ v1');
  assert.equal(r.db.users.find((u) => u.user_id === creatorId).username, 'creator');
  const bad = JSON.parse(JSON.stringify(v1)); bad.content_items[0].assignee_id = 'u_ghost'; bad.content_items[0].title = 'bad';
  await code(op(boss, 'importJson', JSON.stringify(bad)), 'invalid_data');
  assert.equal((await db.query('SELECT title FROM content_items')).rows[0].title, 'จากไฟล์ v1', 'rolled back');
  await code(op(creator, 'importJson', JSON.stringify(v1)), 'forbidden');
});
await t('records with empty ids are rejected (import)', async () => {
  const cur = (await handleGet(client, boss)).db;
  const bad = JSON.parse(JSON.stringify(cur)); bad.users.push({ user_id: '', name: 'x', role: 'viewer', username: 'xyz' });
  await code(op(boss, 'importJson', JSON.stringify(bad)), 'invalid_id');
});
await t('manager deletes item; unknown op rejected', async () => {
  await code(handleOp(client, boss, { op: 'reset', args: [] }), 'bad_op');
  const r = await op(boss, 'deleteItem', itemId); assert.equal(r.db.content_items.length, 0);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
