/* DRT Content Hub — Phase 3 client: username/password login (/api/session)
 * and a store that mirrors the shared database.
 *
 * How writes work: every write runs first on a local copy (core.js, same rules as the server)
 * so validation errors show instantly, then the same call is sent to /api/data. The server
 * re-runs it with the signed-in user as actor (roles enforced server-side) and returns the
 * fresh shared data, which replaces the local copy.
 */
(function () {
  'use strict';
  const H = window.ContentHub;
  const SESSION = '/api/session';
  const PASSWORD = '/api/password';
  const API = '/api/data';
  const POLL_MS = 30000;
  const MUTATIONS = ['createItem', 'updateItem', 'deleteItem', 'transition', 'addFileLink', 'removeFileLink',
    'saveFormat', 'deleteFormat', 'saveUser', 'deleteUser', 'setTarget', 'deleteTarget', 'importJson', 'importCsv'];

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ------------------------------------------------------------------ HTTP
  async function call(url, opts) {
    let res;
    try {
      res = await fetch(url, Object.assign({ credentials: 'same-origin', headers: { 'content-type': 'application/json' } }, opts));
    } catch (e) {
      throw Object.assign(new Error('เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่'), { code: 'network' });
    }
    let body = null;
    try { body = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      const code = (body && (body.code || body.error)) || ('http_' + res.status);
      throw Object.assign(new Error(authMessage(code, body && body.message)), { code, status: res.status, body: body || {} });
    }
    return body;
  }

  const AUTH_MESSAGES = {
    invalid_credentials: 'username หรือรหัสผ่านไม่ถูกต้อง',
    too_many_attempts: 'ลองผิดหลายครั้งเกินไป รอ 15 นาทีแล้วลองใหม่ หรือให้ผู้จัดการแบรนด์ตั้งรหัสใหม่',
    password_too_short: 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว',
    wrong_current_password: 'รหัสผ่านปัจจุบันไม่ถูกต้อง',
    http_429: 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่',
  };
  function authMessage(code, fallback) { return AUTH_MESSAGES[code] || fallback || ('เกิดข้อผิดพลาด (' + code + ')'); }

  // ------------------------------------------------------------------ auth screens
  function showAuth(view, note) {
    document.body.classList.add('signed-out');
    const box = $('#auth-screen');
    box.classList.remove('hidden');
    const views = {
      'sign-in': `<h1>เข้าสู่ระบบ</h1>
        <form id="f-signin"><label>Username<input id="a-user" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label>รหัสผ่าน<input type="password" id="a-pass" autocomplete="current-password" required></label>
        <button class="btn btn-primary" type="submit">เข้าสู่ระบบ</button></form>
        <p class="hint auth-links">ยังไม่มีบัญชีหรือลืมรหัสผ่าน ติดต่อผู้จัดการแบรนด์</p>`,
      'change-password': `<h1>ตั้งรหัสผ่านใหม่</h1>
        <p class="hint">รหัสผ่านนี้เป็นรหัสชั่วคราว กรุณาตั้งรหัสของคุณเองก่อนใช้งาน</p>
        <form id="f-chpw"><label>รหัสผ่านปัจจุบัน<input type="password" id="a-cur" autocomplete="current-password" required></label>
        <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)<input type="password" id="a-new" autocomplete="new-password" minlength="8" required></label>
        <label>ยืนยันรหัสผ่านใหม่<input type="password" id="a-new2" autocomplete="new-password" minlength="8" required></label>
        <button class="btn btn-primary" type="submit">บันทึก</button></form>
        <p class="auth-links"><a href="#" id="a-signout">ออกจากระบบ</a></p>`,
      'loading': `<h1>กำลังโหลด…</h1>`,
    };
    box.innerHTML = `<div class="auth-card"><div class="wordmark auth-mark"><span class="mark">DRT</span>Content Hub</div>
      ${note ? `<div class="auth-note">${esc(note)}</div>` : ''}${views[view]}<div class="err" id="a-err" role="alert"></div></div>`;
    const first = box.querySelector('input');
    if (first) first.focus();
    bindAuth();
  }

  function busy(form, on) { form.querySelectorAll('button, input').forEach(el => { el.disabled = on; }); }
  function onSubmit(id, fn) {
    const form = $('#' + id); if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      $('#a-err').textContent = '';
      busy(form, true);
      try { await fn(); } catch (err) { if ($('#a-err')) $('#a-err').textContent = err.message; busy(form, false); }
    });
  }

  function bindAuth() {
    onSubmit('f-signin', async () => {
      await call(SESSION, { method: 'POST', body: JSON.stringify({ username: $('#a-user').value.trim(), password: $('#a-pass').value }) });
      await boot();
    });
    onSubmit('f-chpw', async () => {
      if ($('#a-new').value !== $('#a-new2').value) throw new Error('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน');
      await changePassword($('#a-cur').value, $('#a-new').value);
      await boot();
    });
    const so = $('#a-signout');
    if (so) so.addEventListener('click', (e) => { e.preventDefault(); signOut(); });
  }

  function changePassword(current, next) {
    return call(PASSWORD, { method: 'POST', body: JSON.stringify({ current, next }) });
  }

  async function signOut() {
    try { await call(SESSION, { method: 'DELETE' }); } catch (e) { /* already signed out */ }
    location.reload();
  }

  // ------------------------------------------------------------------ remote store
  let ui = null;
  const App = { me: null, store: null, signOut, changePassword, setPassword };
  let chain = Promise.resolve();
  let inFlight = 0;

  function setSync(text, kind) {
    const el = $('#sync'); if (!el) return;
    el.textContent = text; el.className = 'sync ' + (kind || '');
  }

  function applyServer(res) {
    App.me = res.me;
    App.store.loadSnapshot(res.db);
    if (ui) ui.render();
  }

  function createRemoteStore() {
    let generated = [];
    const local = H.createStore({ genId: (p) => { const id = H.genId(p); generated.push(id); return id; } });
    const store = Object.assign({}, local);
    MUTATIONS.forEach((op) => {
      store[op] = function () {
        const args = Array.prototype.slice.call(arguments);
        generated = [];
        const result = local[op].apply(null, args); // throws HubError → UI shows it, nothing is sent
        const ids = generated.slice();
        send(op, args.slice(1), ids); // actor (args[0]) is decided by the server
        return result;
      };
    });
    return store;
  }

  function enqueue(task) {
    inFlight++;
    setSync('กำลังบันทึก…', 'busy');
    chain = chain.then(task).then(() => {
      inFlight--;
      if (!inFlight) setSync('บันทึกแล้ว', 'ok');
    }, (err) => {
      inFlight--;
      handleServerError(err);
    });
    return chain;
  }

  function send(op, args, ids) {
    enqueue(async () => applyServer(await call(API, { method: 'POST', body: JSON.stringify({ op, args, ids }) })));
  }

  /** brand_manager sets a temporary password for a staff member (server-only; never stored in the browser). */
  function setPassword(user_id, password) {
    enqueue(async () => {
      applyServer(await call(API, { method: 'POST', body: JSON.stringify({ op: 'setUserPassword', args: [user_id, password] }) }));
      if (ui) ui.toast('ตั้งรหัสผ่านแล้ว', 'ok');
    });
  }

  function handleServerError(err) {
    if (err.status === 401) { showAuth('sign-in', 'หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบอีกครั้ง'); return; }
    if (err.code === 'must_change_password') { showAuth('change-password'); return; }
    setSync('บันทึกไม่สำเร็จ', 'error');
    if (ui) ui.toast('บันทึกไม่สำเร็จ: ' + err.message + ' (โหลดข้อมูลล่าสุดแทน)', 'error');
    refresh();
  }

  function refresh() {
    if (inFlight) return chain;
    return enqueue(async () => applyServer(await call(API, { method: 'GET' })));
  }

  // ------------------------------------------------------------------ boot
  async function boot() {
    showAuth('loading');
    let res;
    try {
      res = await call(API, { method: 'GET' });
    } catch (err) {
      if (err.status === 401) return showAuth('sign-in');
      if (err.code === 'must_change_password') return showAuth('change-password');
      return showAuth('sign-in', err.message);
    }
    if (!App.store) App.store = createRemoteStore();
    applyServer(res);
    $('#auth-screen').classList.add('hidden');
    $('#auth-screen').innerHTML = '';
    document.body.classList.remove('signed-out');
    if (!ui) {
      ui = window.ContentHubStartUI(App);
      setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, POLL_MS);
      window.addEventListener('focus', () => refresh());
    }
    setSync('เชื่อมต่อแล้ว', 'ok');
  }

  window.ContentHubRemote = { App, boot };
  boot();
})();
