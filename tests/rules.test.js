// Run: node tests/rules.test.js
// Loads src/core.js and the sample seed (tests/seed.js) and tests BR-01..BR-13 / US-01..US-06.
const fs = require('fs'); const vm = require('vm'); const assert = require('assert');
const ctx = { console, URL, Date, Math, JSON }; ctx.globalThis = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(__dirname + '/../src/core.js', 'utf8'), ctx);
vm.runInContext(fs.readFileSync(__dirname + '/seed.js', 'utf8'), ctx);
const H = ctx.ContentHub; const { STATUS, ACTION, Rules } = H;

const NOW = new Date(2026, 11, 17, 9, 0, 0); // fixed clock: 2026-12-17
const TODAY = '2026-12-17';
function fresh() { const s = H.createStore({ now: () => NOW }); s.seed(ctx.ContentHubSeed); return s; }
const U = s => ({ c1: s.getUser('u_creator_1'), c2: s.getUser('u_creator_2'), head: s.getUser('u_head_1'), mgr: s.getUser('u_manager_1'), view: s.getUser('u_viewer_1') });
const newItem = (s, u, over) => s.createItem(u, Object.assign({ title: 'Test', brand_id: 'qw', platform: 'facebook', format_id: 'fmt_sample_1', due_date: '2026-12-20' }, over || {}));
const throwsCode = (fn, code) => assert.throws(fn, e => e.code === code, 'expected ' + code);

let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', e.message); } }

console.log('Acceptance criteria');
t('US-01 creator creates own item and submits → head_review', () => {
  const s = fresh(), u = U(s); const it = newItem(s, u.c1);
  assert.equal(it.status, STATUS.IDEA); assert.equal(it.assignee_id, 'u_creator_1');
  s.transition(u.c1, it.content_id, ACTION.START); s.transition(u.c1, it.content_id, ACTION.SUBMIT);
  assert.equal(s.getItem(it.content_id).status, STATUS.HEAD_REVIEW);
  assert.ok(s.listItems({ status: 'head_review' }).some(i => i.content_id === it.content_id));
});
t('US-02 revise without note is blocked; with note → in_progress, revision_count+1 (head & manager)', () => {
  const s = fresh(), u = U(s);
  throwsCode(() => s.transition(u.head, 'ci_sample_2', ACTION.REVISE, '   '), 'note_required');
  assert.equal(s.getItem('ci_sample_2').status, STATUS.HEAD_REVIEW);
  s.transition(u.head, 'ci_sample_2', ACTION.REVISE, 'แก้สี');
  let it = s.getItem('ci_sample_2'); assert.equal(it.status, STATUS.IN_PROGRESS); assert.equal(it.revision_count, 1); assert.equal(it.reply_note, 'แก้สี');
  throwsCode(() => s.transition(u.mgr, 'ci_sample_6', ACTION.REVISE, ''), 'note_required');
  s.transition(u.mgr, 'ci_sample_6', ACTION.REVISE, 'เปลี่ยนภาพ');
  it = s.getItem('ci_sample_6'); assert.equal(it.status, STATUS.IN_PROGRESS); assert.equal(it.revision_count, 1);
});
t('US-03 overdue & due-soon alerts', () => {
  const s = fresh(); const a = s.alerts();
  assert.ok(a.overdue.length >= 3, 'has overdue');
  assert.ok(a.overdue.every(i => i.due_date < TODAY && i.status !== 'posted'));
  assert.ok(a.due_soon.every(i => i.due_date >= TODAY && H.util.daysBetween(TODAY, i.due_date) <= 3));
  assert.ok(!a.overdue.some(i => i.content_id === 'ci_sample_4'), 'posted item never overdue');
});
t('US-04 brand filter returns only that brand', () => {
  const s = fresh(); ['qw', 'wag', 'jetx_moto'].forEach(b => { const l = s.listItems({ brand_id: b }); assert.ok(l.length > 0); assert.ok(l.every(i => i.brand_id === b)); });
  assert.ok(s.listItems({ platform: 'tiktok' }).every(i => i.platform === 'tiktok'));
});
t('US-05 unlimited http(s) links; invalid link rejected and not saved', () => {
  const s = fresh(), u = U(s); const it = newItem(s, u.c1);
  for (let k = 0; k < 25; k++) s.addFileLink(u.c1, it.content_id, 'https://drive.google.com/x' + k, 'f' + k);
  assert.equal(s.getItem(it.content_id).file_links.length, 25);
  ['ftp://x.com/a', 'drive.google.com/x', 'javascript:alert(1)', '', 'https://'].forEach(bad =>
    throwsCode(() => s.addFileLink(u.c1, it.content_id, bad), 'url_invalid'));
  assert.equal(s.getItem(it.content_id).file_links.length, 25);
});
t('US-06 viewer has no write actions', () => {
  const s = fresh(), u = U(s);
  assert.equal(Rules.canCreate(u.view), false);
  s.listItems().forEach(i => { assert.equal(Rules.canEditItem(u.view, i), false); assert.deepEqual(Rules.allowedActions(u.view, i), []); });
  throwsCode(() => newItem(s, u.view), 'forbidden');
  throwsCode(() => s.addFileLink(u.view, 'ci_sample_1', 'https://a.com'), 'forbidden');
});

console.log('Business rules');
t('BR-01 creator edits only own items', () => {
  const s = fresh(), u = U(s);
  assert.equal(Rules.canEditItem(u.c1, s.getItem('ci_sample_1')), true);
  assert.equal(Rules.canEditItem(u.c1, s.getItem('ci_sample_3')), false);
  throwsCode(() => s.updateItem(u.c1, 'ci_sample_3', { title: 'x' }), 'forbidden');
  throwsCode(() => s.transition(u.c2, 'ci_sample_8', ACTION.SUBMIT), 'forbidden');
});
t('BR-02 creator: idea→in_progress, in_progress→head_review only', () => {
  const s = fresh(), u = U(s);
  assert.deepEqual(Rules.allowedActions(u.c2, s.getItem('ci_sample_3')), [ACTION.START]);
  assert.deepEqual(Rules.allowedActions(u.c1, s.getItem('ci_sample_8')), [ACTION.SUBMIT]);
  assert.deepEqual(Rules.allowedActions(u.c1, s.getItem('ci_sample_2')), []); // can't self-approve
});
t('BR-03 head: head_review → manager_review or revise; nothing else', () => {
  const s = fresh(), u = U(s);
  assert.deepEqual(Rules.allowedActions(u.head, s.getItem('ci_sample_2')), [ACTION.HEAD_PASS, ACTION.REVISE]);
  assert.deepEqual(Rules.allowedActions(u.head, s.getItem('ci_sample_6')), []);
  s.transition(u.head, 'ci_sample_2', ACTION.HEAD_PASS); assert.equal(s.getItem('ci_sample_2').status, STATUS.MANAGER_REVIEW);
});
t('BR-04 manager: manager_review → approved or revise', () => {
  const s = fresh(), u = U(s);
  assert.deepEqual(Rules.allowedActions(u.mgr, s.getItem('ci_sample_6')), [ACTION.APPROVE, ACTION.REVISE]);
  assert.deepEqual(Rules.allowedActions(u.mgr, s.getItem('ci_sample_2')), []); // can't skip head
  s.transition(u.mgr, 'ci_sample_6', ACTION.APPROVE); assert.equal(s.getItem('ci_sample_6').status, STATUS.APPROVED);
});
t('BR-05 approved → posted by assignee or manager, records posted_at', () => {
  const s = fresh(), u = U(s);
  assert.deepEqual(Rules.allowedActions(u.c1, s.getItem('ci_sample_7')), []); // not assignee
  assert.deepEqual(Rules.allowedActions(u.head, s.getItem('ci_sample_7')), []);
  s.transition(u.c2, 'ci_sample_7', ACTION.MARK_POSTED);
  assert.equal(s.getItem('ci_sample_7').status, STATUS.POSTED); assert.equal(s.getItem('ci_sample_7').posted_at, NOW.toISOString());
  s.transition(u.mgr, 'ci_sample_11', ACTION.MARK_POSTED); assert.equal(s.getItem('ci_sample_11').status, STATUS.POSTED);
});
t('BR-06 revision_count counts only revisions, not first submit', () => {
  const s = fresh(), u = U(s); const it = newItem(s, u.c1);
  s.transition(u.c1, it.content_id, ACTION.START); s.transition(u.c1, it.content_id, ACTION.SUBMIT);
  assert.equal(s.getItem(it.content_id).revision_count, 0);
  s.transition(u.head, it.content_id, ACTION.REVISE, 'a'); s.transition(u.c1, it.content_id, ACTION.SUBMIT);
  s.transition(u.head, it.content_id, ACTION.HEAD_PASS); s.transition(u.mgr, it.content_id, ACTION.REVISE, 'b');
  assert.equal(s.getItem(it.content_id).revision_count, 2);
});
t('BR-07 overdue: due < today and not posted', () => {
  assert.equal(Rules.isOverdue({ due_date: '2026-12-16', status: 'approved' }, TODAY), true);
  assert.equal(Rules.isOverdue({ due_date: '2026-12-17', status: 'idea' }, TODAY), false);
  assert.equal(Rules.isOverdue({ due_date: '2026-12-01', status: 'posted' }, TODAY), false);
});
t('BR-08 due soon: 0..3 days and not posted', () => {
  const f = (d, s) => Rules.isDueSoon({ due_date: d, status: s || 'idea' }, TODAY);
  assert.equal(f('2026-12-17'), true); assert.equal(f('2026-12-20'), true);
  assert.equal(f('2026-12-21'), false); assert.equal(f('2026-12-16'), false); assert.equal(f('2026-12-18', 'posted'), false);
  assert.equal(Rules.isDueSoon({ due_date: '2027-01-02', status: 'idea' }, '2026-12-30'), true); // across year
});
t('BR-09 on time when posted_at ≤ due_date', () => {
  assert.equal(Rules.isOnTime({ status: 'posted', due_date: '2026-12-10', posted_at: new Date(2026, 11, 10, 23, 30).toISOString() }), true);
  assert.equal(Rules.isOnTime({ status: 'posted', due_date: '2026-12-10', posted_at: new Date(2026, 11, 11, 3, 0).toISOString() }), false);
  assert.equal(Rules.isOnTime({ status: 'approved', due_date: '2026-12-10', posted_at: null }), null);
});
t('BR-10 only manager deletes / manages settings', () => {
  const s = fresh(), u = U(s);
  [u.c1, u.head, u.view].forEach(x => {
    throwsCode(() => s.deleteItem(x, 'ci_sample_1'), 'forbidden');
    throwsCode(() => s.setTarget(x, 'qw', 'fmt_sample_1', '2026-12', 15), 'forbidden');
    throwsCode(() => s.saveFormat(x, null, 'Reel'), 'forbidden');
    throwsCode(() => s.saveUser(x, null, 'New', 'mkt_creator'), 'forbidden');
  });
  s.setTarget(u.mgr, 'qw', 'fmt_sample_1', '2026-12', 15); assert.equal(s.listTargets()[0].target_count, 15);
  s.setTarget(u.mgr, 'qw', 'fmt_sample_1', '2026-12', 16); assert.equal(s.listTargets().length, 1);
  s.deleteItem(u.mgr, 'ci_sample_1'); assert.equal(s.getItem('ci_sample_1'), null);
});
t('BR-11 viewer: every write throws', () => {
  const s = fresh(), u = U(s);
  throwsCode(() => s.updateItem(u.view, 'ci_sample_1', { title: 'x' }), 'forbidden');
  throwsCode(() => s.transition(u.view, 'ci_sample_2', ACTION.HEAD_PASS), 'forbidden');
  throwsCode(() => s.deleteItem(u.view, 'ci_sample_1'), 'forbidden');
});
t('BR-12 URL validation', () => {
  assert.ok(Rules.isValidUrl('https://drive.google.com/a')); assert.ok(Rules.isValidUrl('http://www.canva.com/x'));
  assert.ok(!Rules.isValidUrl('www.canva.com')); assert.ok(!Rules.isValidUrl('mailto:a@b.com')); assert.ok(!Rules.isValidUrl('https://localhost'));
});
t('BR-13 due_date change after approved is logged; history kept', () => {
  const s = fresh(), u = U(s);
  const before = s.getLogs('ci_sample_7').length;
  s.updateItem(u.c2, 'ci_sample_7', { due_date: '2026-12-25' });
  const logs = s.getLogs('ci_sample_7'); assert.equal(logs.length, before + 1);
  assert.match(logs[logs.length - 1].note, /due_date/);
  const b2 = s.getLogs('ci_sample_8').length; s.updateItem(u.c1, 'ci_sample_8', { due_date: '2026-12-30' });
  assert.equal(s.getLogs('ci_sample_8').length, b2, 'no log before approval');
});

console.log('Data / export-import');
t('status_log records every transition', () => {
  const s = fresh(), u = U(s); s.transition(u.head, 'ci_sample_2', ACTION.HEAD_PASS);
  const l = s.getLogs('ci_sample_2').pop(); assert.equal(l.from_status, 'head_review'); assert.equal(l.to_status, 'manager_review'); assert.equal(l.by_user_id, 'u_head_1');
});
t('JSON export → import round-trip', () => {
  const s = fresh(); const j = s.exportJson(); const s2 = H.createStore({ now: () => NOW }); s2.importJson(U(s).mgr, j);
  assert.deepEqual(s2.listItems(), s.listItems()); assert.deepEqual(s2.listUsers(), s.listUsers());
});
t('JSON import rejects malformed file and keeps data', () => {
  const s = fresh(); const n = s.listItems().length;
  throwsCode(() => s.importJson(U(s).mgr, '{not json'), 'import_invalid');
  throwsCode(() => s.importJson(U(s).mgr, '{"users":[]}'), 'import_invalid');
  assert.equal(s.listItems().length, n);
});
t('CSV export → import round-trip (Thai, commas, quotes, links)', () => {
  const s = fresh(), u = U(s);
  s.updateItem(u.c1, 'ci_sample_1', { caption: 'บรรทัด 1, "คำพูด"\nบรรทัด 2' });
  const csv = s.exportCsv(); const s2 = H.createStore({ now: () => NOW }); s2.seed(ctx.ContentHubSeed);
  s2.importCsv(U(s).mgr, csv);
  assert.equal(s2.getItem('ci_sample_1').caption, 'บรรทัด 1, "คำพูด"\nบรรทัด 2');
  assert.equal(s2.getItem('ci_sample_1').file_links[0].url, 'https://www.canva.com/design/sample-qw-1');
  assert.equal(s2.listItems().length, s.listItems().length);
});
t('CSV import rejects wrong header / bad rows', () => {
  const s = fresh();
  throwsCode(() => s.importCsv(U(s).mgr, 'a,b,c\n1,2,3'), 'import_invalid');
  const bad = H.CSV_COLUMNS.join(',') + '\nx,Title,bogus_brand,facebook,fmt_sample_1,u_creator_1,2026-12-20,idea,,,0,,,';
  throwsCode(() => s.importCsv(U(s).mgr, bad), 'import_invalid');
});
t('import is brand_manager only (server-enforced)', () => {
  const s = fresh(), u = U(s); const j = s.exportJson();
  throwsCode(() => s.importJson(u.c1, j), 'forbidden'); throwsCode(() => s.importJson(u.head, j), 'forbidden');
  throwsCode(() => s.importCsv(u.c1, s.exportCsv()), 'forbidden');
});
t('username: saved lower-case, unique, validated; JSON import keeps existing usernames', () => {
  const s = fresh(), u = U(s);
  s.saveUser(u.mgr, 'u_creator_1', 'ครีเอเตอร์', 'mkt_creator', ' Nok.P ');
  assert.equal(s.getUser('u_creator_1').username, 'nok.p');
  throwsCode(() => s.saveUser(u.mgr, 'u_creator_2', 'x', 'mkt_creator', 'nok.p'), 'username_taken');
  throwsCode(() => s.saveUser(u.mgr, 'u_creator_2', 'x', 'mkt_creator', 'มีช่อง ว่าง'), 'username_invalid');
  throwsCode(() => s.saveUser(u.mgr, 'u_creator_2', 'x', 'mkt_creator', 'ab'), 'username_invalid');
  throwsCode(() => s.saveUser(u.c1, 'u_creator_2', 'x', 'mkt_creator', 'bee'), 'forbidden');
  throwsCode(() => s.saveUser(u.mgr, 'u_manager_1', 'x', 'viewer'), 'self');
  s.saveUser(u.mgr, 'u_manager_1', 'ผจก', 'brand_manager', 'boss');
  throwsCode(() => s.saveUser(s.getUser('u_manager_1'), 'u_manager_1', 'ผจก', 'brand_manager', 'boss2'), 'self');
  const old = JSON.parse(s.exportJson()); old.users.forEach(x => delete x.username);
  s.importJson(s.getUser('u_manager_1'), JSON.stringify(Object.assign(old, { users: old.users.filter(x => x.user_id !== 'u_manager_1') })));
  assert.ok(s.listUsers().some(x => x.username === 'boss'), 'manager kept');
  assert.equal(s.getUser('u_creator_1').username, 'nok.p');
});
t('genId is injectable (server reuses client ids)', () => {
  const ids = ['ci_fromclient1'];
  const s = H.createStore({ now: () => NOW, genId: p => ids.shift() || H.genId(p) }); s.seed(ctx.ContentHubSeed);
  assert.equal(newItem(s, s.getUser('u_creator_1')).content_id, 'ci_fromclient1');
});
t('no customer-data fields in content_item', () => {
  const s = fresh(); const keys = Object.keys(s.listItems()[0]).sort();
  assert.deepEqual(keys, ['assignee_id', 'brand_id', 'caption', 'content_id', 'created_at', 'due_date', 'file_links', 'format_id', 'platform', 'posted_at', 'reply_note', 'revision_count', 'status', 'title'].sort());
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
