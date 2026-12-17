/* DRT Content Hub — UI layer. Reads/writes data only via `store` (remote.js wraps core.js).
 * Started by remote.js once the user is signed in and the shared data is loaded. */
window.ContentHubStartUI = function (App) {
  'use strict';
  const H = window.ContentHub;
  const { STATUS, STATUS_ORDER, STATUS_LABEL, ROLE, ROLE_LABEL, PLATFORM, PLATFORM_LABEL, BRANDS, ACTION, ACTION_LABEL, Rules } = H;
  const { todayStr, daysBetween, parseDateStr } = H.util;

  const store = App.store;
  const state = {
    view: 'board',
    user_id: App.me.user_id,
    filter: { brand_id: '', platform: '', mine: false },
    calMonth: todayStr().slice(0, 7),
  };

  const $ = (sel, el) => (el || document).querySelector(sel);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const brandOf = (id) => BRANDS.find(b => b.brand_id === id) || { short: id, name: id };
  const brandChip = (id) => `<span class="brand-chip brand-${esc(id)}" title="${esc(brandOf(id).name)}">${esc(brandOf(id).short)}</span>`;
  const userName = (id) => (store.getUser(id) || { name: '—' }).name;
  const formatName = (id) => (store.listFormats().find(f => f.format_id === id) || { name: '—' }).name;
  const TH_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const TH_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const fmtDate = (s) => { const d = parseDateStr(s); return d ? d.getDate() + ' ' + TH_MONTHS[d.getMonth()] + ' ' + (d.getFullYear() + 543 - 2500) : '—'; };
  const fmtDateTime = (iso) => { if (!iso) return '—'; const d = new Date(iso); return fmtDate(todayStr(d)) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

  // The signed-in user. Role comes from the server (never chosen in the UI).
  function me() { return store.getUser(App.me.user_id) || App.me; }

  // ---------------------------------------------------------------- toasts
  function toast(msg, kind) {
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || '');
    el.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    el.textContent = msg;
    $('#toasts').appendChild(el);
    setTimeout(() => el.remove(), kind === 'error' ? 5000 : 3000);
  }
  function attempt(fn, okMsg) {
    try { const r = fn(); if (okMsg) toast(okMsg, 'ok'); render(); return r === undefined ? true : r; }
    catch (e) { toast(e.message || String(e), 'error'); return false; }
  }

  // ---------------------------------------------------------------- header
  function renderHeader() {
    const u = me();
    $('#me-name').textContent = u ? u.name : '—';
    $('#role-pill').textContent = u ? ROLE_LABEL[u.role] : '—';
    document.querySelectorAll('.tab').forEach(t => t.setAttribute('aria-selected', String(t.dataset.view === state.view)));
    $('#tab-settings').classList.toggle('hidden', !Rules.canManageSettings(u));
  }

  // ---------------------------------------------------------------- alerts (FR-05)
  function renderAlerts() {
    const { overdue, due_soon } = store.alerts();
    const today = todayStr();
    const chip = (i, kind) => {
      const d = daysBetween(today, i.due_date);
      const when = kind === 'over' ? `เลย ${-d} วัน` : (d === 0 ? 'วันนี้' : `อีก ${d} วัน`);
      return `<button class="alert-item" data-open="${esc(i.content_id)}">${esc(brandOf(i.brand_id).short)} · ${esc(i.title)} · ${when}</button>`;
    };
    $('#alerts').innerHTML = `
      <div class="alert-group overdue" role="region" aria-label="งานเลยกำหนด">
        <h3>⚠ เลยกำหนด (${overdue.length})</h3>
        <div class="alert-list">${overdue.map(i => chip(i, 'over')).join('') || '<span class="alert-empty">ไม่มีงานเลยกำหนด</span>'}</div>
      </div>
      <div class="alert-group soon" role="region" aria-label="งานใกล้ครบกำหนด">
        <h3>⏰ ใกล้ครบกำหนด ภายใน ${H.DUE_SOON_DAYS} วัน (${due_soon.length})</h3>
        <div class="alert-list">${due_soon.map(i => chip(i, 'soon')).join('') || '<span class="alert-empty">ไม่มีงานใกล้ครบกำหนด</span>'}</div>
      </div>`;
  }

  // ---------------------------------------------------------------- toolbar
  function renderToolbar() {
    const u = me();
    const showFilters = state.view === 'board' || state.view === 'calendar';
    $('#toolbar').classList.toggle('hidden', !showFilters);
    if (!showFilters) return;
    $('#toolbar').innerHTML = `
      <label>แบรนด์
        <select id="f-brand"><option value="">ทุกแบรนด์</option>
          ${BRANDS.map(b => `<option value="${b.brand_id}" ${state.filter.brand_id === b.brand_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}
        </select></label>
      <label>แพลตฟอร์ม
        <select id="f-platform"><option value="">ทุกแพลตฟอร์ม</option>
          ${Object.values(PLATFORM).map(p => `<option value="${p}" ${state.filter.platform === p ? 'selected' : ''}>${PLATFORM_LABEL[p]}</option>`).join('')}
        </select></label>
      <label><input type="checkbox" id="f-mine" ${state.filter.mine ? 'checked' : ''}> เฉพาะงานที่ฉันรับผิดชอบ</label>
      <span class="spacer"></span>
      ${Rules.canCreate(u) ? '<button class="btn btn-accent" id="btn-new">+ สร้างงานใหม่</button>' : '<span class="tag">โหมดดูอย่างเดียว</span>'}`;
  }

  function filteredItems() {
    return store.listItems({ brand_id: state.filter.brand_id || undefined, platform: state.filter.platform || undefined })
      .filter(i => !state.filter.mine || i.assignee_id === state.user_id);
  }

  // ---------------------------------------------------------------- board (FR-01)
  function cardHtml(i, today) {
    const over = Rules.isOverdue(i, today), soon = Rules.isDueSoon(i, today);
    const onTime = Rules.isOnTime(i);
    let due = `<span>📅 ${fmtDate(i.due_date)}</span>`;
    if (over) due = `<span class="due-overdue">📅 ${fmtDate(i.due_date)} · เลยกำหนด</span>`;
    else if (soon) due = `<span class="due-soon">📅 ${fmtDate(i.due_date)} · ใกล้ครบ</span>`;
    return `<button class="card ${over ? 'is-overdue' : soon ? 'is-soon' : ''}" data-open="${esc(i.content_id)}" aria-label="${esc(i.title)}">
      <div class="card-top">${brandChip(i.brand_id)}<span class="tag">${PLATFORM_LABEL[i.platform]}</span>
        ${over ? '<span class="tag tag-danger">เลยกำหนด</span>' : ''}
        ${onTime === true ? '<span class="tag tag-ok">ทันกำหนด</span>' : onTime === false ? '<span class="tag tag-warn">ลงช้า</span>' : ''}
      </div>
      <div class="card-title">${esc(i.title)}</div>
      <div class="card-meta">
        ${due}<span>👤 ${esc(userName(i.assignee_id))}</span>
        ${i.file_links.length ? `<span>🔗 ${i.file_links.length} ลิงก์</span>` : ''}
        ${i.revision_count ? `<span>↺ แก้ ${i.revision_count} รอบ</span>` : ''}
      </div></button>`;
  }

  function renderBoard() {
    const items = filteredItems(), today = todayStr();
    if (!store.listItems().length) {
      return `<div class="empty-state"><p>ยังไม่มีงานในระบบ</p>${Rules.canCreate(me()) ? '<button class="btn btn-accent" id="btn-new-empty">+ สร้างงานแรก</button>' : ''}</div>`;
    }
    return `<div class="board">${STATUS_ORDER.map(s => {
      const col = items.filter(i => i.status === s).sort((a, b) => a.due_date.localeCompare(b.due_date));
      return `<section class="col" data-status="${s}" aria-label="${STATUS_LABEL[s]}">
        <div class="col-head"><span>${STATUS_LABEL[s]}</span><span class="count">${col.length}</span></div>
        <div class="col-body">${col.map(i => cardHtml(i, today)).join('') || '<div class="col-empty">—</div>'}</div></section>`;
    }).join('')}</div>`;
  }

  // ---------------------------------------------------------------- calendar (FR-04)
  function renderCalendar() {
    const [y, m] = state.calMonth.split('-').map(Number);
    const first = new Date(y, m - 1, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday first
    const start = new Date(y, m - 1, 1 - startOffset);
    const today = todayStr();
    const byDate = {};
    filteredItems().forEach(i => { (byDate[i.due_date] = byDate[i.due_date] || []).push(i); });
    const days = [];
    for (let k = 0; k < 42; k++) {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + k);
      const ds = todayStr(d);
      const list = (byDate[ds] || []);
      days.push(`<div class="cal-day ${d.getMonth() !== m - 1 ? 'other' : ''} ${ds === today ? 'today' : ''}">
        <div class="cal-date">${d.getDate()}</div>
        ${list.map(i => `<button class="cal-item ${Rules.isOverdue(i, today) ? 'is-overdue' : ''} ${i.status === STATUS.POSTED ? 'is-posted' : ''}" data-open="${esc(i.content_id)}" title="${esc(i.title)} — ${STATUS_LABEL[i.status]}">
          ${brandChip(i.brand_id)}<span class="t">${Rules.isOverdue(i, today) ? '⚠ ' : ''}${i.status === STATUS.POSTED ? '✓ ' : ''}${esc(i.title)}</span></button>`).join('')}
      </div>`);
      if (k >= 34 && d.getMonth() !== m - 1 && d.getDay() === 0) break;
    }
    return `<div class="cal-wrap">
      <div class="cal-nav">
        <button class="btn btn-sm" id="cal-prev" aria-label="เดือนก่อน">‹</button>
        <h2>${TH_MONTHS_FULL[m - 1]} ${y + 543}</h2>
        <button class="btn btn-sm" id="cal-next" aria-label="เดือนถัดไป">›</button>
        <button class="btn btn-sm" id="cal-today">เดือนนี้</button>
        <span class="small-note">แสดงตามวันกำหนดลงโพสต์ (due_date) · ⚠ = เลยกำหนด · ✓ = ลงแล้ว</span>
      </div>
      <div class="cal">${['จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.', 'อา.'].map(d => `<div class="cal-dow">${d}</div>`).join('')}${days.join('')}</div>
    </div>`;
  }

  // ---------------------------------------------------------------- settings (BR-10)
  function renderSettings() {
    const u = me();
    if (!Rules.canManageSettings(u)) return '<div class="readonly-note">เฉพาะผู้จัดการแบรนด์ (brand_manager) เท่านั้นที่ตั้งค่าได้</div>';
    const formats = store.listFormats(), users = store.listUsers();
    const targets = store.listTargets().slice().sort((a, b) => (b.month + a.brand_id).localeCompare(a.month + b.brand_id));
    return `<div class="panel-wrap">
      <section class="panel"><h2>Format</h2><p class="hint">รายการ Format จริงของแต่ละแบรนด์ยังรอยืนยัน (OQ-03) — เพิ่ม/แก้ชื่อได้ที่นี่ (ต้องมีอย่างน้อย 1 รายการก่อนสร้างงาน)</p>
        <table><tbody>${formats.map(f => `<tr><td><input value="${esc(f.name)}" data-fmt-name="${esc(f.format_id)}" aria-label="ชื่อ Format"></td>
          <td><button class="btn btn-sm" data-fmt-save="${esc(f.format_id)}">บันทึก</button> <button class="btn btn-sm btn-danger" data-fmt-del="${esc(f.format_id)}">ลบ</button></td></tr>`).join('')}</tbody></table>
        <div class="row-form"><input id="new-fmt" placeholder="ชื่อ Format ใหม่"><button class="btn btn-primary btn-sm" id="add-fmt">เพิ่ม</button></div>
      </section>
      <section class="panel wide"><h2>ผู้ใช้ (พนักงาน MKT)</h2><p class="hint">ตั้ง username + รหัสผ่านชั่วคราวให้พนักงาน (ระบบบังคับให้เปลี่ยนรหัสตอนเข้าครั้งแรก) · ลืมรหัส = กด "ตั้งรหัสใหม่" · บทบาทกำหนดที่นี่เท่านั้น · ไม่มีข้อมูลลูกค้า</p>
        <table><tbody>${users.map(x => `<tr><td><input value="${esc(x.name)}" data-user-name="${esc(x.user_id)}" aria-label="ชื่อ"></td>
          <td><input value="${esc(x.username || '')}" data-user-username="${esc(x.user_id)}" placeholder="username" aria-label="username" autocomplete="off"></td>
          <td><select data-user-role="${esc(x.user_id)}" aria-label="บทบาท">${Object.values(ROLE).map(r => `<option value="${r}" ${x.role === r ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></td>
          <td><button class="btn btn-sm" data-user-save="${esc(x.user_id)}">บันทึก</button> <button class="btn btn-sm" data-user-pw="${esc(x.user_id)}">ตั้งรหัสใหม่</button> <button class="btn btn-sm btn-danger" data-user-del="${esc(x.user_id)}">ลบ</button></td></tr>`).join('')}</tbody></table>
        <div class="row-form"><input id="new-user" placeholder="ชื่อพนักงาน"><input id="new-user-username" placeholder="username" autocomplete="off"><input type="password" id="new-user-pw" placeholder="รหัสผ่านชั่วคราว (≥ 8 ตัว)" autocomplete="new-password"><select id="new-user-role">${Object.values(ROLE).map(r => `<option value="${r}">${ROLE_LABEL[r]}</option>`).join('')}</select><button class="btn btn-primary btn-sm" id="add-user">เพิ่ม</button></div>
      </section>
      <section class="panel"><h2>เป้ารายเดือน (ต่อแบรนด์ × Format)</h2><p class="hint">ใช้กับรายงานนับยอด (P1) — ยังไม่ได้ตั้งค่าเริ่มต้น</p>
        <table><thead><tr><th>เดือน</th><th>แบรนด์</th><th>Format</th><th>เป้า</th><th></th></tr></thead><tbody>
          ${targets.map(t => `<tr><td>${esc(t.month)}</td><td>${brandChip(t.brand_id)}</td><td>${esc(formatName(t.format_id))}</td><td>${t.target_count}</td>
            <td><button class="btn btn-sm btn-danger" data-tgt-del="${esc(t.brand_id + '|' + t.format_id + '|' + t.month)}">ลบ</button></td></tr>`).join('') || '<tr><td colspan="5" class="small-note">ยังไม่มีเป้า</td></tr>'}
        </tbody></table>
        <div class="row-form">
          <input type="month" id="tgt-month" value="${todayStr().slice(0, 7)}" aria-label="เดือน">
          <select id="tgt-brand" aria-label="แบรนด์">${BRANDS.map(b => `<option value="${b.brand_id}">${esc(b.short)}</option>`).join('')}</select>
          <select id="tgt-format" aria-label="Format">${formats.map(f => `<option value="${esc(f.format_id)}">${esc(f.name)}</option>`).join('')}</select>
          <input type="number" min="0" step="1" id="tgt-count" placeholder="จำนวน" style="width:80px" aria-label="จำนวนเป้า">
          <button class="btn btn-primary btn-sm" id="add-tgt">บันทึกเป้า</button>
        </div>
      </section></div>`;
  }

  // ---------------------------------------------------------------- data (FR-08)
  function renderData() {
    const u = me();
    const canImport = Rules.canManageSettings(u);
    return `<div class="panel-wrap">
      <section class="panel"><h2>Export (สำรองข้อมูล)</h2>
        <p class="hint">ข้อมูลเก็บในฐานข้อมูลกลาง ทุกคนในทีมเห็นชุดเดียวกัน · Export เพื่อเก็บสำรองหรือส่งต่อ</p>
        <div class="row-form"><button class="btn btn-primary" id="exp-json">Export JSON (ทั้งระบบ)</button><button class="btn" id="exp-csv">Export CSV (รายการงาน)</button></div>
      </section>
      <section class="panel"><h2>Import</h2>
        <p class="hint">JSON = แทนที่ข้อมูลทั้งหมดของทั้งทีม (ใช้ย้ายข้อมูลจากไฟล์ v1 ได้) · CSV = เพิ่ม/อัปเดตรายการงานตาม content_id (ใช้รูปแบบเดียวกับไฟล์ Export) · เฉพาะผู้จัดการแบรนด์</p>
        ${canImport ? `<div class="row-form">
          <label class="btn">Import JSON<input type="file" id="imp-json" accept=".json,application/json" class="hidden"></label>
          <label class="btn">Import CSV<input type="file" id="imp-csv" accept=".csv,text/csv" class="hidden"></label></div>` : '<p class="small-note">เฉพาะผู้จัดการแบรนด์นำเข้าข้อมูลได้</p>'}
      </section>
    </div>`;
  }

  // ---------------------------------------------------------------- item modal
  function itemFormFields(item, editable, actor) {
    const dis = editable ? '' : 'disabled';
    const users = store.listUsers().filter(u => u.role !== ROLE.VIEWER);
    const lockAssignee = !editable || actor.role === ROLE.MKT_CREATOR;
    return `<div class="grid-2">
      <div class="field full"><label for="i-title">ชื่องาน *</label><input id="i-title" value="${esc(item.title)}" ${dis}></div>
      <div class="field"><label for="i-brand">แบรนด์ *</label><select id="i-brand" ${dis}>${BRANDS.map(b => `<option value="${b.brand_id}" ${item.brand_id === b.brand_id ? 'selected' : ''}>${esc(b.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="i-platform">แพลตฟอร์ม *</label><select id="i-platform" ${dis}>${Object.values(PLATFORM).map(p => `<option value="${p}" ${item.platform === p ? 'selected' : ''}>${PLATFORM_LABEL[p]}</option>`).join('')}</select></div>
      <div class="field"><label for="i-format">Format *</label><select id="i-format" ${dis}>${store.listFormats().map(f => `<option value="${esc(f.format_id)}" ${item.format_id === f.format_id ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select></div>
      <div class="field"><label for="i-due">วันกำหนดลงโพสต์ (due date) *</label><input type="date" id="i-due" value="${esc(item.due_date)}" ${dis}></div>
      <div class="field"><label for="i-assignee">ผู้รับผิดชอบ *</label><select id="i-assignee" ${lockAssignee ? 'disabled' : ''}>${users.map(u => `<option value="${esc(u.user_id)}" ${item.assignee_id === u.user_id ? 'selected' : ''}>${esc(u.name)} — ${ROLE_LABEL[u.role]}</option>`).join('')}</select></div>
      <div class="field full"><label for="i-caption">แคปชัน</label><textarea id="i-caption" ${dis}>${esc(item.caption)}</textarea></div>
    </div>`;
  }
  function readForm() {
    return {
      title: $('#i-title').value, brand_id: $('#i-brand').value, platform: $('#i-platform').value,
      format_id: $('#i-format').value, due_date: $('#i-due').value, assignee_id: $('#i-assignee').value, caption: $('#i-caption').value,
    };
  }

  let lastFocus = null;
  function openModal(html, small) {
    lastFocus = document.activeElement;
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-backdrop" id="backdrop"><div class="modal ${small ? 'small' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
    const f = root.querySelector('input:not([disabled]), textarea:not([disabled]), select:not([disabled]), button');
    if (f) f.focus();
  }
  function closeModal() { $('#modal-root').innerHTML = ''; if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus(); }

  function confirmDialog(message, okLabel, onOk) {
    openModal(`<div class="modal-head"><h2>ยืนยัน</h2></div><div class="modal-body"><p style="margin:0">${esc(message)}</p></div>
      <div class="modal-foot"><button class="btn" data-close>ยกเลิก</button><button class="btn btn-danger" id="confirm-ok">${esc(okLabel)}</button></div>`, true);
    $('#confirm-ok').onclick = () => { closeModal(); onOk(); };
  }

  function openChangeOwnPassword() {
    openModal(`<div class="modal-head"><h2>เปลี่ยนรหัสผ่าน</h2><button class="close-x" data-close aria-label="ปิด">×</button></div>
      <div class="modal-body">
        <div class="field"><label for="cp-cur">รหัสผ่านปัจจุบัน</label><input type="password" id="cp-cur" autocomplete="current-password"></div>
        <div class="field"><label for="cp-new">รหัสผ่านใหม่ (อย่างน้อย 8 ตัว)</label><input type="password" id="cp-new" autocomplete="new-password"></div>
        <div class="field"><label for="cp-new2">ยืนยันรหัสผ่านใหม่</label><input type="password" id="cp-new2" autocomplete="new-password"></div>
        <div class="err" id="cp-err" role="alert"></div></div>
      <div class="modal-foot"><button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" id="cp-save">บันทึก</button></div>`, true);
    $('#cp-save').onclick = async () => {
      if ($('#cp-new').value.length < 8) { $('#cp-err').textContent = 'รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัว'; return; }
      if ($('#cp-new').value !== $('#cp-new2').value) { $('#cp-err').textContent = 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน'; return; }
      try { await App.changePassword($('#cp-cur').value, $('#cp-new').value); closeModal(); toast('เปลี่ยนรหัสผ่านแล้ว', 'ok'); }
      catch (e) { $('#cp-err').textContent = e.message; }
    };
  }

  function openSetPassword(user_id) {
    const target = store.getUser(user_id);
    if (!target) return;
    openModal(`<div class="modal-head"><h2>ตั้งรหัสผ่านใหม่: ${esc(target.name)}</h2><button class="close-x" data-close aria-label="ปิด">×</button></div>
      <div class="modal-body"><div class="field"><label for="pw-new">รหัสผ่านชั่วคราว (อย่างน้อย 8 ตัว)</label><input type="password" id="pw-new" autocomplete="new-password"></div>
      <p class="small-note">ผู้ใช้จะถูกออกจากระบบทุกเครื่อง และต้องเปลี่ยนรหัสเองตอนเข้าครั้งถัดไป · แจ้งรหัสนี้กับเจ้าตัวโดยตรง</p><div class="err" id="pw-err" role="alert"></div></div>
      <div class="modal-foot"><button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" id="pw-save">บันทึก</button></div>`, true);
    $('#pw-save').onclick = () => {
      const pw = $('#pw-new').value;
      if (pw.length < 8) { $('#pw-err').textContent = 'รหัสผ่านต้องยาวอย่างน้อย 8 ตัว'; return; }
      App.setPassword(user_id, pw); closeModal();
    };
  }

  function openNewItem() {
    const u = me();
    const blank = { title: '', brand_id: state.filter.brand_id || 'qw', platform: state.filter.platform || 'facebook', format_id: (store.listFormats()[0] || {}).format_id,
      due_date: todayStr(), assignee_id: u.role === ROLE.MKT_CREATOR ? u.user_id : (store.listUsers().find(x => x.role === ROLE.MKT_CREATOR) || u).user_id, caption: '' };
    openModal(`<div class="modal-head"><h2>สร้างงานใหม่</h2><button class="close-x" data-close aria-label="ปิด">×</button></div>
      <div class="modal-body">${itemFormFields(blank, true, u)}<p class="small-note">งานใหม่เริ่มที่สถานะ "ไอเดีย" · 1 ชิ้นต่อ 1 แพลตฟอร์ม · แนบลิงก์ไฟล์ได้หลังสร้างงาน</p></div>
      <div class="modal-foot"><button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" id="create-save">สร้างงาน</button></div>`);
    $('#create-save').onclick = () => {
      const it = attempt(() => store.createItem(me(), readForm()), 'สร้างงานแล้ว');
      if (it) openItem(it.content_id);
    };
  }

  function openItem(content_id) {
    const item = store.getItem(content_id);
    if (!item) return;
    const u = me();
    const editable = Rules.canEditItem(u, item);
    const actions = Rules.allowedActions(u, item);
    const today = todayStr();
    const over = Rules.isOverdue(item, today), soon = Rules.isDueSoon(item, today), onTime = Rules.isOnTime(item);
    const logs = store.getLogs(content_id).slice().reverse();
    const canRevise = actions.includes(ACTION.REVISE);
    const forward = actions.filter(a => a !== ACTION.REVISE);
    const nextHint = {
      idea: 'ผู้รับผิดชอบกด "เริ่มทำ"', in_progress: 'ผู้รับผิดชอบกด "ส่งตรวจ" → หัวหน้าทีม MKT', head_review: 'หัวหน้าทีม MKT ตรวจ (ผ่าน/ส่งแก้)',
      manager_review: 'ผู้จัดการแบรนด์อนุมัติ (อนุมัติ/ส่งแก้)', approved: 'ผู้รับผิดชอบหรือผู้จัดการแบรนด์กด "ลงโพสต์แล้ว"', posted: 'เสร็จสิ้น',
    }[item.status];

    openModal(`<div class="modal-head">${brandChip(item.brand_id)}<h2>${esc(item.title)}</h2>
        <span class="tag tag-status">${STATUS_LABEL[item.status]}</span>
        ${over ? '<span class="tag tag-danger">เลยกำหนด</span>' : soon ? '<span class="tag tag-warn">ใกล้ครบกำหนด</span>' : ''}
        ${onTime === true ? '<span class="tag tag-ok">ทันกำหนด</span>' : onTime === false ? '<span class="tag tag-warn">ลงช้า</span>' : ''}
        <button class="close-x" data-close aria-label="ปิด">×</button></div>
      <div class="modal-body">
        ${item.reply_note && item.status === STATUS.IN_PROGRESS ? `<div class="box revise"><div class="section-title">หมายเหตุส่งแก้ล่าสุด (รอบที่ ${item.revision_count})</div>${esc(item.reply_note)}</div>` : ''}
        <div class="actions-box">
          <div class="small-note" style="margin:0">ขั้นต่อไป: ${esc(nextHint)} · ส่งแก้แล้ว ${item.revision_count} รอบ${item.posted_at ? ' · ลงโพสต์เมื่อ ' + fmtDateTime(item.posted_at) : ''}</div>
          ${actions.length ? `<div class="actions-row">${forward.map(a => `<button class="btn btn-primary" data-act="${a}">${ACTION_LABEL[a]}</button>`).join('')}
            ${canRevise ? `<button class="btn btn-danger" id="show-revise">${ACTION_LABEL.revise}…</button>` : ''}</div>
            ${canRevise ? `<div id="revise-box" class="hidden"><div class="field"><label for="revise-note">หมายเหตุส่งแก้ (บังคับ) *</label><textarea id="revise-note" placeholder="ระบุสิ่งที่ต้องแก้ให้ชัดเจน เพื่อแก้ครั้งเดียวจบ"></textarea></div>
              <div class="actions-row" style="margin-top:6px"><button class="btn btn-danger" id="do-revise">ยืนยันส่งแก้</button><span class="err" id="revise-err" role="alert"></span></div></div>` : ''}`
          : `<div class="small-note" style="margin:0">${Rules.canWrite(u) ? 'บทบาทของคุณไม่มีขั้นตอนที่ทำได้กับงานนี้ในสถานะนี้' : 'โหมดดูอย่างเดียว'}</div>`}
        </div>
        ${itemFormFields(item, editable, u)}
        <div class="box"><div class="section-title">ลิงก์ไฟล์ (${item.file_links.length})</div>
          <ul class="links">${item.file_links.map((l, idx) => `<li>🔗 <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${esc(l.label)}</a>
            <span class="small-note" style="margin:0">${esc(userName(l.added_by))}</span>
            ${editable ? `<button class="btn btn-sm btn-danger" data-link-del="${idx}" aria-label="ลบลิงก์">ลบ</button>` : ''}</li>`).join('') || '<li class="small-note">ยังไม่มีลิงก์</li>'}</ul>
          ${editable ? `<div class="link-form"><input id="link-label" placeholder="ชื่อไฟล์ เช่น Artwork v2" style="max-width:200px" aria-label="ชื่อลิงก์"><input id="link-url" placeholder="https://drive.google.com/... / Canva / Lark" aria-label="URL"><button class="btn btn-primary btn-sm" id="link-add">เพิ่มลิงก์</button></div>
          <div class="err" id="link-err" role="alert"></div>` : ''}
          <div class="small-note">ระบบตรวจได้แค่รูปแบบ URL (http/https) ไม่ได้ตรวจว่าลิงก์เปิดได้หรือมีสิทธิ์เข้าถึงใน Drive/Canva/Lark</div>
        </div>
        <div class="box"><div class="section-title">ประวัติ (status_log)</div>
          <ul class="log">${logs.map(l => `<li><span class="when">${fmtDateTime(l.at)}</span>${esc(userName(l.by_user_id))}: ${l.from_status ? esc(STATUS_LABEL[l.from_status]) + ' → ' : ''}${esc(STATUS_LABEL[l.to_status])}${l.note ? ' — ' + esc(l.note) : ''}</li>`).join('') || '<li>—</li>'}</ul>
        </div>
      </div>
      <div class="modal-foot">
        ${Rules.canDelete(u) ? '<button class="btn btn-danger" id="item-del" style="margin-right:auto">ลบงาน</button>' : ''}
        <button class="btn" data-close>ปิด</button>
        ${editable ? '<button class="btn btn-primary" id="item-save">บันทึกการแก้ไข</button>' : ''}
      </div>`);

    const reopen = () => openItem(content_id);
    document.querySelectorAll('[data-act]').forEach(b => b.onclick = () => {
      if (attempt(() => store.transition(me(), content_id, b.dataset.act), ACTION_LABEL[b.dataset.act] + ' แล้ว')) reopen();
    });
    if ($('#show-revise')) $('#show-revise').onclick = () => { $('#revise-box').classList.remove('hidden'); $('#revise-note').focus(); };
    if ($('#do-revise')) $('#do-revise').onclick = () => {
      try { store.transition(me(), content_id, ACTION.REVISE, $('#revise-note').value); toast('ส่งแก้แล้ว', 'ok'); render(); reopen(); }
      catch (e) { $('#revise-err').textContent = e.message; $('#revise-note').focus(); }
    };
    if ($('#item-save')) $('#item-save').onclick = () => { if (attempt(() => store.updateItem(me(), content_id, readForm()), 'บันทึกแล้ว')) reopen(); };
    if ($('#link-add')) $('#link-add').onclick = () => {
      try { store.addFileLink(me(), content_id, $('#link-url').value, $('#link-label').value); toast('เพิ่มลิงก์แล้ว', 'ok'); render(); reopen(); }
      catch (e) { $('#link-err').textContent = e.message; $('#link-url').focus(); }
    };
    document.querySelectorAll('[data-link-del]').forEach(b => b.onclick = () => {
      if (attempt(() => store.removeFileLink(me(), content_id, Number(b.dataset.linkDel)), 'ลบลิงก์แล้ว')) reopen();
    });
    if ($('#item-del')) $('#item-del').onclick = () => confirmDialog('ลบงาน "' + item.title + '" ? ลบแล้วกู้คืนไม่ได้ (นอกจาก Import ไฟล์สำรอง)', 'ลบงาน',
      () => attempt(() => store.deleteItem(me(), content_id), 'ลบงานแล้ว'));
  }

  // ---------------------------------------------------------------- downloads / uploads
  function download(name, text, mime) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }
  function readFile(input, cb) {
    const f = input.files && input.files[0]; if (!f) return;
    const r = new FileReader(); r.onload = () => { cb(String(r.result)); input.value = ''; }; r.readAsText(f, 'utf-8');
  }

  // ---------------------------------------------------------------- render
  function render() {
    renderHeader();
    renderAlerts();
    renderToolbar();
    const views = { board: renderBoard, calendar: renderCalendar, settings: renderSettings, data: renderData };
    if (state.view === 'settings' && !Rules.canManageSettings(me())) state.view = 'board';
    $('#view').innerHTML = (views[state.view] || renderBoard)();
  }

  // ---------------------------------------------------------------- events (delegated)
  document.addEventListener('click', (e) => {
    const t = e.target.closest('button, [data-open], .tab') || e.target;
    if (t.closest && t.closest('[data-close]')) return closeModal();
    if (e.target.id === 'backdrop') return closeModal();
    const open = t.closest && t.closest('[data-open]');
    if (open) return openItem(open.dataset.open);
    if (t.classList && t.classList.contains('tab')) { state.view = t.dataset.view; closeModal(); return render(); }
    const u = me();
    switch (t.id) {
      case 'btn-new': case 'btn-new-empty': return openNewItem();
      case 'cal-prev': case 'cal-next': {
        const [y, m] = state.calMonth.split('-').map(Number);
        const d = new Date(y, m - 1 + (t.id === 'cal-next' ? 1 : -1), 1);
        state.calMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); return render();
      }
      case 'cal-today': state.calMonth = todayStr().slice(0, 7); return render();
      case 'btn-signout': return App.signOut();
      case 'btn-chpw': return openChangeOwnPassword();
      case 'exp-json': return download('content-hub-backup-' + todayStr() + '.json', store.exportJson(), 'application/json');
      case 'exp-csv': return download('content-hub-items-' + todayStr() + '.csv', store.exportCsv(), 'text/csv;charset=utf-8');
      case 'add-fmt': return attempt(() => store.saveFormat(u, null, $('#new-fmt').value), 'เพิ่ม Format แล้ว');
      case 'add-user': {
        const pw = $('#new-user-pw').value;
        if (pw.length < 8) return toast('รหัสผ่านชั่วคราวต้องยาวอย่างน้อย 8 ตัว', 'error');
        const before = new Set(store.listUsers().map(x => x.user_id));
        if (!attempt(() => store.saveUser(u, null, $('#new-user').value, $('#new-user-role').value, $('#new-user-username').value), 'เพิ่มผู้ใช้แล้ว')) return;
        const created = store.listUsers().find(x => !before.has(x.user_id));
        if (created) App.setPassword(created.user_id, pw);
        return;
      }
      case 'add-tgt': return attempt(() => store.setTarget(u, $('#tgt-brand').value, $('#tgt-format').value, $('#tgt-month').value, $('#tgt-count').value === '' ? NaN : $('#tgt-count').value), 'บันทึกเป้าแล้ว');
      default: break;
    }
    const ds = t.dataset || {};
    if (ds.fmtSave) return attempt(() => store.saveFormat(u, ds.fmtSave, $(`[data-fmt-name="${ds.fmtSave}"]`).value), 'บันทึกแล้ว');
    if (ds.fmtDel) return attempt(() => store.deleteFormat(u, ds.fmtDel), 'ลบ Format แล้ว');
    if (ds.userSave) return attempt(() => store.saveUser(u, ds.userSave, $(`[data-user-name="${ds.userSave}"]`).value, $(`[data-user-role="${ds.userSave}"]`).value, $(`[data-user-username="${ds.userSave}"]`).value), 'บันทึกแล้ว');
    if (ds.userPw) return openSetPassword(ds.userPw);
    if (ds.userDel) return attempt(() => store.deleteUser(u, ds.userDel), 'ลบผู้ใช้แล้ว');
    if (ds.tgtDel) { const [b, f, m] = ds.tgtDel.split('|'); return attempt(() => store.deleteTarget(u, b, f, m), 'ลบเป้าแล้ว'); }
  });
  document.addEventListener('change', (e) => {
    const id = e.target.id;
    if (id === 'f-brand') { state.filter.brand_id = e.target.value; return render(); }
    if (id === 'f-platform') { state.filter.platform = e.target.value; return render(); }
    if (id === 'f-mine') { state.filter.mine = e.target.checked; return render(); }
    if (id === 'imp-json') return readFile(e.target, (txt) => confirmDialog('Import JSON จะแทนที่ข้อมูลทั้งหมดของทั้งทีม (username/รหัสผ่านของผู้ใช้เดิมยังอยู่) ดำเนินการต่อ?', 'Import',
      () => { const n = attempt(() => store.importJson(me(), txt)); if (n !== false) toast('Import สำเร็จ ' + n + ' งาน', 'ok'); }));
    if (id === 'imp-csv') return readFile(e.target, (txt) => { const n = attempt(() => store.importCsv(me(), txt)); if (n !== false) toast('Import CSV สำเร็จ ' + n + ' งาน', 'ok'); });
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#modal-root').innerHTML) closeModal(); });

  render();
  return { render, closeModal, toast };
};
