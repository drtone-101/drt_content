/* DRT Content Hub — Phase 3 client: login (Neon Auth via same-origin /api/auth proxy)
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
  const AUTH = '/api/auth';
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
  const authPost = (path, data) => call(AUTH + path, { method: 'POST', body: JSON.stringify(data || {}) });

  const AUTH_MESSAGES = {
    INVALID_EMAIL_OR_PASSWORD: 'email หรือรหัสผ่านไม่ถูกต้อง',
    USER_ALREADY_EXISTS: 'email นี้สมัครไว้แล้ว ให้เข้าสู่ระบบแทน',
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: 'email นี้สมัครไว้แล้ว ให้เข้าสู่ระบบแทน',
    PASSWORD_TOO_SHORT: 'รหัสผ่านสั้นเกินไป (อย่างน้อย 8 ตัวอักษร)',
    PASSWORD_TOO_LONG: 'รหัสผ่านยาวเกินไป',
    INVALID_EMAIL: 'รูปแบบ email ไม่ถูกต้อง',
    INVALID_OTP: 'รหัสยืนยันไม่ถูกต้อง',
    OTP_EXPIRED: 'รหัสยืนยันหมดอายุ กด "ส่งรหัสใหม่"',
    TOO_MANY_ATTEMPTS: 'ลองผิดหลายครั้งเกินไป กด "ส่งรหัสใหม่"',
    EMAIL_NOT_VERIFIED: 'ยังไม่ได้ยืนยัน email',
    http_429: 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่',
  };
  function authMessage(code, fallback) { return AUTH_MESSAGES[code] || fallback || ('เกิดข้อผิดพลาด (' + code + ')'); }

  // ------------------------------------------------------------------ auth screens
  let pendingEmail = '';
  function showAuth(view, note) {
    document.body.classList.add('signed-out');
    const box = $('#auth-screen');
    box.classList.remove('hidden');
    const views = {
      'sign-in': `<h1>เข้าสู่ระบบ</h1>
        <form id="f-signin"><label>Email<input type="email" id="a-email" autocomplete="username" required value="${esc(pendingEmail)}"></label>
        <label>รหัสผ่าน<input type="password" id="a-pass" autocomplete="current-password" required></label>
        <button class="btn btn-primary" type="submit">เข้าสู่ระบบ</button></form>
        <p class="auth-links"><a href="#" data-auth="sign-up">สมัครใช้งาน (ครั้งแรก)</a> · <a href="#" data-auth="forgot">ลืมรหัสผ่าน</a></p>`,
      'sign-up': `<h1>สมัครใช้งาน</h1>
        <p class="hint">ใช้ email ที่ผู้จัดการแบรนด์เพิ่มไว้ในระบบ ระบบจะส่งรหัสยืนยันไปที่ email นี้</p>
        <form id="f-signup"><label>ชื่อ<input id="a-name" autocomplete="name" required></label>
        <label>Email<input type="email" id="a-email" autocomplete="username" required value="${esc(pendingEmail)}"></label>
        <label>รหัสผ่าน (อย่างน้อย 8 ตัว)<input type="password" id="a-pass" autocomplete="new-password" minlength="8" required></label>
        <button class="btn btn-primary" type="submit">สมัคร</button></form>
        <p class="auth-links"><a href="#" data-auth="sign-in">มีบัญชีแล้ว เข้าสู่ระบบ</a></p>`,
      'verify': `<h1>ยืนยัน email</h1>
        <p class="hint">ใส่รหัสที่ส่งไปที่ <b>${esc(pendingEmail)}</b> (ผู้ส่ง Neon Auth · ถ้าไม่เห็นให้ดูในโฟลเดอร์ Spam)</p>
        <form id="f-verify"><label>รหัสยืนยัน<input id="a-otp" inputmode="numeric" autocomplete="one-time-code" required></label>
        <button class="btn btn-primary" type="submit">ยืนยัน</button></form>
        <p class="auth-links"><a href="#" id="a-resend">ส่งรหัสใหม่</a> · <a href="#" data-auth="sign-in">กลับไปหน้าเข้าสู่ระบบ</a></p>`,
      'forgot': `<h1>ลืมรหัสผ่าน</h1>
        <form id="f-forgot"><label>Email<input type="email" id="a-email" autocomplete="username" required value="${esc(pendingEmail)}"></label>
        <button class="btn btn-primary" type="submit">ส่งรหัสตั้งรหัสผ่านใหม่</button></form>
        <p class="auth-links"><a href="#" data-auth="sign-in">กลับไปหน้าเข้าสู่ระบบ</a></p>`,
      'reset': `<h1>ตั้งรหัสผ่านใหม่</h1>
        <p class="hint">ใส่รหัสที่ส่งไปที่ <b>${esc(pendingEmail)}</b></p>
        <form id="f-reset"><label>รหัสยืนยัน<input id="a-otp" inputmode="numeric" autocomplete="one-time-code" required></label>
        <label>รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)<input type="password" id="a-pass" autocomplete="new-password" minlength="8" required></label>
        <button class="btn btn-primary" type="submit">บันทึกรหัสผ่านใหม่</button></form>
        <p class="auth-links"><a href="#" data-auth="sign-in">กลับไปหน้าเข้าสู่ระบบ</a></p>`,
      'no-access': `<h1>ยังไม่มีสิทธิ์เข้าใช้</h1>
        <p>บัญชี <b>${esc(pendingEmail)}</b> ยังไม่อยู่ในรายชื่อพนักงานของระบบ</p>
        <p class="hint">ให้ผู้จัดการแบรนด์เพิ่ม email นี้ในหน้า "ตั้งค่า → ผู้ใช้" แล้วกดลองอีกครั้ง</p>
        <p class="auth-links"><button class="btn btn-primary" id="a-retry">ลองอีกครั้ง</button> <button class="btn" id="a-signout">ออกจากระบบ</button></p>`,
      'loading': `<h1>กำลังโหลด…</h1>`,
    };
    box.innerHTML = `<div class="auth-card"><div class="wordmark auth-mark"><span class="mark">DRT</span>Content Hub</div>
      ${note ? `<div class="auth-note">${esc(note)}</div>` : ''}${views[view]}<div class="err" id="a-err" role="alert"></div></div>`;
    const first = box.querySelector('input:not([value]), input[value=""], input');
    if (first && view !== 'loading') first.focus();
    bindAuth(view);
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

  function bindAuth(view) {
    document.querySelectorAll('[data-auth]').forEach(a => a.addEventListener('click', (e) => { e.preventDefault(); showAuth(a.dataset.auth); }));
    onSubmit('f-signin', async () => {
      pendingEmail = $('#a-email').value.trim();
      try {
        await authPost('/sign-in/email', { email: pendingEmail, password: $('#a-pass').value });
      } catch (err) {
        if (err.code === 'EMAIL_NOT_VERIFIED') return showAuth('verify', 'ส่งรหัสยืนยันไปที่ email แล้ว');
        throw err;
      }
      await boot();
    });
    onSubmit('f-signup', async () => {
      pendingEmail = $('#a-email').value.trim();
      await authPost('/sign-up/email', { name: $('#a-name').value.trim(), email: pendingEmail, password: $('#a-pass').value });
      showAuth('verify', 'สมัครแล้ว ส่งรหัสยืนยันไปที่ email แล้ว');
    });
    onSubmit('f-verify', async () => {
      await authPost('/email-otp/verify-email', { email: pendingEmail, otp: $('#a-otp').value.trim() });
      await boot();
    });
    onSubmit('f-forgot', async () => {
      pendingEmail = $('#a-email').value.trim();
      await authPost('/email-otp/send-verification-otp', { email: pendingEmail, type: 'forget-password' });
      showAuth('reset');
    });
    onSubmit('f-reset', async () => {
      await authPost('/email-otp/reset-password', { email: pendingEmail, otp: $('#a-otp').value.trim(), password: $('#a-pass').value });
      showAuth('sign-in', 'ตั้งรหัสผ่านใหม่แล้ว เข้าสู่ระบบได้เลย');
    });
    const resend = $('#a-resend');
    if (resend) resend.addEventListener('click', async (e) => {
      e.preventDefault();
      try { await authPost('/email-otp/send-verification-otp', { email: pendingEmail, type: 'email-verification' }); $('#a-err').textContent = 'ส่งรหัสใหม่แล้ว'; }
      catch (err) { $('#a-err').textContent = err.message; }
    });
    if ($('#a-retry')) $('#a-retry').addEventListener('click', () => boot());
    if ($('#a-signout')) $('#a-signout').addEventListener('click', () => signOut());
  }

  async function signOut() {
    try { await authPost('/sign-out', {}); } catch (e) { /* already signed out */ }
    location.reload();
  }

  // ------------------------------------------------------------------ remote store
  let ui = null;
  const App = { me: null, store: null, signOut };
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

  function handleServerError(err) {
    if (err.status === 401) { showAuth('sign-in', 'หมดเวลาเข้าสู่ระบบ กรุณาเข้าสู่ระบบอีกครั้ง'); return; }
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
      if (err.code === 'email_not_verified') {
        pendingEmail = err.body.email || pendingEmail;
        try { await authPost('/email-otp/send-verification-otp', { email: pendingEmail, type: 'email-verification' }); } catch (e) { /* user can press resend */ }
        return showAuth('verify', 'ส่งรหัสยืนยันไปที่ email แล้ว');
      }
      if (err.code === 'not_registered') { pendingEmail = err.body.email || pendingEmail; return showAuth('no-access'); }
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

  // Server error messages for /api/data codes (shown on the auth screen).
  AUTH_MESSAGES.not_registered = 'บัญชีนี้ยังไม่มีสิทธิ์เข้าใช้';

  window.ContentHubRemote = { App, boot };
  boot();
})();
