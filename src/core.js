/* DRT Content Hub — core module (enums, business rules, data access).
 * No DOM access in this file. UI talks to data only through `Store`.
 * Data model contract: PRD §11. Any change → CHANGELOG.md.
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------------
  // Enums (single source of truth)
  // ---------------------------------------------------------------------------
  const STATUS = Object.freeze({
    IDEA: 'idea',
    IN_PROGRESS: 'in_progress',
    HEAD_REVIEW: 'head_review',
    MANAGER_REVIEW: 'manager_review',
    APPROVED: 'approved',
    POSTED: 'posted',
  });
  const STATUS_ORDER = Object.freeze([
    STATUS.IDEA, STATUS.IN_PROGRESS, STATUS.HEAD_REVIEW,
    STATUS.MANAGER_REVIEW, STATUS.APPROVED, STATUS.POSTED,
  ]);
  const STATUS_LABEL = Object.freeze({
    idea: 'ไอเดีย',
    in_progress: 'กำลังทำ',
    head_review: 'รอหัวหน้าตรวจ',
    manager_review: 'รอผู้จัดการแบรนด์อนุมัติ',
    approved: 'อนุมัติแล้ว',
    posted: 'ลงโพสต์แล้ว',
  });

  const ROLE = Object.freeze({
    MKT_CREATOR: 'mkt_creator',
    MKT_HEAD: 'mkt_head',
    BRAND_MANAGER: 'brand_manager',
    VIEWER: 'viewer',
  });
  const ROLE_LABEL = Object.freeze({
    mkt_creator: 'ผู้สร้างคอนเทนต์',
    mkt_head: 'หัวหน้าทีม MKT',
    brand_manager: 'ผู้จัดการแบรนด์',
    viewer: 'Viewer (ดูอย่างเดียว)',
  });

  const PLATFORM = Object.freeze({ FACEBOOK: 'facebook', TIKTOK: 'tiktok', INSTAGRAM: 'instagram' });
  const PLATFORM_LABEL = Object.freeze({ facebook: 'Facebook', tiktok: 'TikTok', instagram: 'Instagram' });

  // brand_id values fixed by PRD §11. `chip` is a CSS class (colors live in CSS variables).
  const BRANDS = Object.freeze([
    Object.freeze({ brand_id: 'qw', name: 'Quickwash', short: 'QW' }),
    Object.freeze({ brand_id: 'wag', name: 'Lodon Wash & GO', short: 'WAG' }),
    Object.freeze({ brand_id: 'jetx_moto', name: 'JetX by Lodon', short: 'JetX' }),
  ]);
  const BRAND_IDS = BRANDS.map(b => b.brand_id);

  // Transition actions (UI buttons map 1:1 to these)
  const ACTION = Object.freeze({
    START: 'start',            // idea -> in_progress
    SUBMIT: 'submit',          // in_progress -> head_review
    HEAD_PASS: 'head_pass',    // head_review -> manager_review
    APPROVE: 'approve',        // manager_review -> approved
    REVISE: 'revise',          // head_review|manager_review -> in_progress (note required)
    MARK_POSTED: 'mark_posted',// approved -> posted
  });
  const ACTION_LABEL = Object.freeze({
    start: 'เริ่มทำ',
    submit: 'ส่งตรวจ',
    head_pass: 'ผ่าน (ส่งต่อผู้จัดการแบรนด์)',
    approve: 'อนุมัติ',
    revise: 'ส่งแก้',
    mark_posted: 'ลงโพสต์แล้ว',
  });
  const ACTION_TARGET = Object.freeze({
    start: STATUS.IN_PROGRESS,
    submit: STATUS.HEAD_REVIEW,
    head_pass: STATUS.MANAGER_REVIEW,
    approve: STATUS.APPROVED,
    revise: STATUS.IN_PROGRESS,
    mark_posted: STATUS.POSTED,
  });

  const DUE_SOON_DAYS = 3; // BR-08
  const STORAGE_KEY = 'drt_content_hub_v1';
  const SCHEMA_VERSION = 1;

  // ---------------------------------------------------------------------------
  // Date helpers (local dates as 'YYYY-MM-DD')
  // ---------------------------------------------------------------------------
  function pad(n) { return String(n).padStart(2, '0'); }
  function toDateStr(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function todayStr(now) { return toDateStr(now || new Date()); }
  function parseDateStr(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return (dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d) ? dt : null;
  }
  function addDays(dateStr, n) {
    const d = parseDateStr(dateStr); d.setDate(d.getDate() + n); return toDateStr(d);
  }
  /** Whole days from `a` to `b` (b - a). */
  function daysBetween(a, b) {
    const da = parseDateStr(a), db = parseDateStr(b);
    return Math.round((Date.UTC(db.getFullYear(), db.getMonth(), db.getDate()) -
      Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())) / 86400000);
  }

  // ---------------------------------------------------------------------------
  // Business rules (pure functions; BR-xx refer to PRD §10)
  // ---------------------------------------------------------------------------
  const Rules = {
    /** BR-11: viewer has no write actions. */
    canWrite(user) { return !!user && user.role !== ROLE.VIEWER; },

    /** Who may create items. Not viewer (BR-11). Creators always own what they create. */
    canCreate(user) { return Rules.canWrite(user); },

    /** BR-01 / BR-10: edit item fields (title, links, caption, due date...). */
    canEditItem(user, item) {
      if (!Rules.canWrite(user) || !item) return false;
      if (user.role === ROLE.MKT_CREATOR) return item.assignee_id === user.user_id; // BR-01
      if (user.role === ROLE.BRAND_MANAGER) return true;
      if (user.role === ROLE.MKT_HEAD) return true;
      return false;
    },

    /** BR-10: only brand_manager may delete items / manage targets, formats, users. */
    canDelete(user) { return !!user && user.role === ROLE.BRAND_MANAGER; },
    canManageSettings(user) { return !!user && user.role === ROLE.BRAND_MANAGER; },

    /** BR-02..BR-05: list of actions this user may perform on this item now. */
    allowedActions(user, item) {
      if (!Rules.canWrite(user) || !item) return [];
      const isAssignee = item.assignee_id === user.user_id;
      const acts = [];
      switch (item.status) {
        case STATUS.IDEA:
          if (user.role === ROLE.MKT_CREATOR && isAssignee) acts.push(ACTION.START); // BR-02
          break;
        case STATUS.IN_PROGRESS:
          if (user.role === ROLE.MKT_CREATOR && isAssignee) acts.push(ACTION.SUBMIT); // BR-02
          break;
        case STATUS.HEAD_REVIEW:
          if (user.role === ROLE.MKT_HEAD) acts.push(ACTION.HEAD_PASS, ACTION.REVISE); // BR-03
          break;
        case STATUS.MANAGER_REVIEW:
          if (user.role === ROLE.BRAND_MANAGER) acts.push(ACTION.APPROVE, ACTION.REVISE); // BR-04
          break;
        case STATUS.APPROVED:
          if (isAssignee || user.role === ROLE.BRAND_MANAGER) acts.push(ACTION.MARK_POSTED); // BR-05
          break;
        default: break;
      }
      return acts;
    },

    /** BR-07 */
    isOverdue(item, today) {
      return !!item.due_date && item.status !== STATUS.POSTED && item.due_date < (today || todayStr());
    },

    /** BR-08: 0..3 days left and not posted. */
    isDueSoon(item, today) {
      if (!item.due_date || item.status === STATUS.POSTED) return false;
      const d = daysBetween(today || todayStr(), item.due_date);
      return d >= 0 && d <= DUE_SOON_DAYS;
    },

    /** BR-09: posted on/before due date. Returns null when not posted. */
    isOnTime(item) {
      if (item.status !== STATUS.POSTED || !item.posted_at) return null;
      return todayStr(new Date(item.posted_at)) <= item.due_date; // compare in local date
    },

    /** BR-12: only http(s) URLs with a host. */
    isValidUrl(url) {
      if (typeof url !== 'string') return false;
      const s = url.trim();
      if (!/^https?:\/\//i.test(s)) return false;
      try { const u = new URL(s); return (u.protocol === 'http:' || u.protocol === 'https:') && !!u.hostname && u.hostname.includes('.'); }
      catch (e) { return false; }
    },
  };

  // ---------------------------------------------------------------------------
  // Validation errors (UI shows `message` in Thai)
  // ---------------------------------------------------------------------------
  class HubError extends Error {
    constructor(code, message) { super(message); this.code = code; }
  }

  function normalizeUsername(s) { return String(s || '').trim().toLowerCase(); }
  /** Login name: 3-32 chars of a-z, 0-9, dot, dash, underscore. */
  function isValidUsername(s) { return /^[a-z0-9._-]{3,32}$/.test(s); }

  function genId(prefix) {
    return prefix + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // ---------------------------------------------------------------------------
  // Store — the only data access layer. Swap `adapter` for a backend in Phase 3.
  // ---------------------------------------------------------------------------
  function memoryAdapter() {
    let raw = null;
    return { read: () => raw, write: (s) => { raw = s; }, clear: () => { raw = null; } };
  }
  function localStorageAdapter(key) {
    return {
      read: () => root.localStorage.getItem(key),
      write: (s) => root.localStorage.setItem(key, s),
      clear: () => root.localStorage.removeItem(key),
    };
  }

  function emptyDb() {
    return {
      schema_version: SCHEMA_VERSION,
      brands: BRANDS.map(b => ({ brand_id: b.brand_id, name: b.name })),
      users: [], formats: [], content_items: [], status_logs: [], monthly_targets: [],
    };
  }

  function createStore(opts) {
    opts = opts || {};
    const adapter = opts.adapter || memoryAdapter();
    const clock = opts.now || (() => new Date());
    const newId = opts.genId || genId; // injectable so a server can reuse ids generated by the client
    let db = null;

    function nowIso() { return clock().toISOString(); }
    function today() { return todayStr(clock()); }
    function persist() { adapter.write(JSON.stringify(db)); }
    function load() {
      const raw = adapter.read();
      if (raw) {
        try { db = normalizeDb(JSON.parse(raw)); return true; } catch (e) { /* fall through */ }
      }
      db = emptyDb();
      return false;
    }
    function ensure() { if (!db) load(); }

    function getUser(id) { ensure(); return db.users.find(u => u.user_id === id) || null; }
    function getItem(id) { ensure(); return db.content_items.find(i => i.content_id === id) || null; }

    function log(content_id, from_status, to_status, by_user_id, note) {
      db.status_logs.push({ content_id, from_status, to_status, by_user_id, at: nowIso(), note: note || '' });
    }

    function validateItemFields(f) {
      if (!f.title || !String(f.title).trim()) throw new HubError('title_required', 'กรุณาใส่ชื่องาน');
      if (!BRAND_IDS.includes(f.brand_id)) throw new HubError('brand_invalid', 'กรุณาเลือกแบรนด์');
      if (!Object.values(PLATFORM).includes(f.platform)) throw new HubError('platform_invalid', 'กรุณาเลือกแพลตฟอร์ม');
      if (!db.formats.some(x => x.format_id === f.format_id)) throw new HubError('format_invalid', 'กรุณาเลือก Format');
      const a = db.users.find(u => u.user_id === f.assignee_id);
      if (!a) throw new HubError('assignee_invalid', 'กรุณาเลือกผู้รับผิดชอบ');
      if (!parseDateStr(f.due_date)) throw new HubError('due_date_invalid', 'กรุณาใส่วันกำหนดลงโพสต์');
    }

    const api = {
      load, today,
      reset() { adapter.clear(); db = emptyDb(); persist(); },
      snapshot() { ensure(); return JSON.parse(JSON.stringify(db)); },

      // ---- reads
      listUsers() { ensure(); return db.users.slice(); },
      listFormats() { ensure(); return db.formats.slice(); },
      listBrands() { ensure(); return db.brands.slice(); },
      listItems(filter) {
        ensure();
        filter = filter || {};
        return db.content_items.filter(i =>
          (!filter.brand_id || i.brand_id === filter.brand_id) &&
          (!filter.platform || i.platform === filter.platform) &&
          (!filter.status || i.status === filter.status));
      },
      listTargets() { ensure(); return db.monthly_targets.slice(); },
      getItem, getUser,
      getLogs(content_id) { ensure(); return db.status_logs.filter(l => l.content_id === content_id); },
      alerts() {
        ensure(); const t = today();
        const byDue = (a, b) => a.due_date.localeCompare(b.due_date);
        return {
          overdue: db.content_items.filter(i => Rules.isOverdue(i, t)).sort(byDue),
          due_soon: db.content_items.filter(i => Rules.isDueSoon(i, t)).sort(byDue),
        };
      },

      // ---- item writes
      createItem(actor, fields) {
        ensure();
        if (!Rules.canCreate(actor)) throw new HubError('forbidden', 'บทบาทนี้สร้างงานไม่ได้');
        const f = Object.assign({}, fields);
        if (actor.role === ROLE.MKT_CREATOR) f.assignee_id = actor.user_id; // creator owns own work
        validateItemFields(f);
        const item = {
          content_id: newId('ci'),
          title: String(f.title).trim(),
          brand_id: f.brand_id,
          platform: f.platform,
          format_id: f.format_id,
          assignee_id: f.assignee_id,
          due_date: f.due_date,
          status: STATUS.IDEA,
          file_links: [],
          caption: f.caption || '',
          revision_count: 0,
          reply_note: '',
          posted_at: null,
          created_at: nowIso(),
        };
        db.content_items.push(item);
        log(item.content_id, null, STATUS.IDEA, actor.user_id, 'สร้างงาน');
        persist();
        return item;
      },

      updateItem(actor, content_id, fields) {
        ensure();
        const item = getItem(content_id);
        if (!item) throw new HubError('not_found', 'ไม่พบงาน');
        if (!Rules.canEditItem(actor, item)) throw new HubError('forbidden', 'คุณไม่มีสิทธิ์แก้งานนี้');
        const editable = ['title', 'brand_id', 'platform', 'format_id', 'assignee_id', 'due_date', 'caption'];
        const next = Object.assign({}, item);
        editable.forEach(k => { if (k in fields) next[k] = fields[k]; });
        if (actor.role === ROLE.MKT_CREATOR) next.assignee_id = item.assignee_id; // creator can't hand off
        next.title = String(next.title || '').trim();
        validateItemFields(next);
        // BR-13: due_date change after approval is logged, history never deleted
        if (next.due_date !== item.due_date &&
            (item.status === STATUS.APPROVED || item.status === STATUS.POSTED)) {
          log(item.content_id, item.status, item.status, actor.user_id,
            'เปลี่ยน due_date: ' + item.due_date + ' → ' + next.due_date);
        }
        Object.assign(item, next);
        persist();
        return item;
      },

      deleteItem(actor, content_id) {
        ensure();
        if (!Rules.canDelete(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์ลบงานได้'); // BR-10
        const idx = db.content_items.findIndex(i => i.content_id === content_id);
        if (idx < 0) throw new HubError('not_found', 'ไม่พบงาน');
        db.content_items.splice(idx, 1);
        persist();
      },

      /** Status transitions — BR-02..BR-06. */
      transition(actor, content_id, action, note) {
        ensure();
        const item = getItem(content_id);
        if (!item) throw new HubError('not_found', 'ไม่พบงาน');
        if (!Rules.allowedActions(actor, item).includes(action)) {
          throw new HubError('forbidden', 'บทบาทนี้ทำขั้นตอนนี้ไม่ได้');
        }
        const from = item.status;
        const to = ACTION_TARGET[action];
        const trimmed = (note || '').trim();
        if (action === ACTION.REVISE) {
          if (!trimmed) throw new HubError('note_required', 'ต้องใส่หมายเหตุก่อนส่งแก้'); // BR-06
          item.revision_count += 1;
          item.reply_note = trimmed;
        }
        if (action === ACTION.MARK_POSTED) item.posted_at = nowIso(); // BR-05
        item.status = to;
        log(item.content_id, from, to, actor.user_id, trimmed);
        persist();
        return item;
      },

      addFileLink(actor, content_id, url, label) {
        ensure();
        const item = getItem(content_id);
        if (!item) throw new HubError('not_found', 'ไม่พบงาน');
        if (!Rules.canEditItem(actor, item)) throw new HubError('forbidden', 'คุณไม่มีสิทธิ์แก้งานนี้');
        if (!Rules.isValidUrl(url)) throw new HubError('url_invalid', 'ลิงก์ไม่ถูกต้อง ต้องขึ้นต้นด้วย http:// หรือ https://'); // BR-12
        const link = { url: url.trim(), label: (label || '').trim() || url.trim(), added_by: actor.user_id, added_at: nowIso() };
        item.file_links.push(link);
        persist();
        return link;
      },

      removeFileLink(actor, content_id, index) {
        ensure();
        const item = getItem(content_id);
        if (!item || !Rules.canEditItem(actor, item)) throw new HubError('forbidden', 'คุณไม่มีสิทธิ์แก้งานนี้');
        item.file_links.splice(index, 1);
        persist();
      },

      // ---- settings (brand_manager only, BR-10)
      saveFormat(actor, format_id, name) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        if (!name || !name.trim()) throw new HubError('name_required', 'กรุณาใส่ชื่อ Format');
        if (format_id) { const f = db.formats.find(x => x.format_id === format_id); if (f) f.name = name.trim(); }
        else db.formats.push({ format_id: newId('fmt'), name: name.trim() });
        persist();
      },
      deleteFormat(actor, format_id) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        if (db.content_items.some(i => i.format_id === format_id)) throw new HubError('in_use', 'มีงานใช้ Format นี้อยู่ ลบไม่ได้');
        db.formats = db.formats.filter(f => f.format_id !== format_id);
        db.monthly_targets = db.monthly_targets.filter(t => t.format_id !== format_id);
        persist();
      },
      /** `username` is the staff member's login name (Phase 3). Empty = cannot log in. */
      saveUser(actor, user_id, name, role, username) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        if (!name || !name.trim()) throw new HubError('name_required', 'กรุณาใส่ชื่อ');
        if (!Object.values(ROLE).includes(role)) throw new HubError('role_invalid', 'บทบาทไม่ถูกต้อง');
        const existing = user_id ? db.users.find(x => x.user_id === user_id) : null;
        const uname = username === undefined ? (existing ? existing.username || '' : '') : normalizeUsername(username);
        if (uname && !isValidUsername(uname)) throw new HubError('username_invalid', 'username ต้องเป็น a-z, 0-9, . _ - ยาว 3-32 ตัว');
        if (uname && db.users.some(x => x.user_id !== user_id && (x.username || '') === uname)) throw new HubError('username_taken', 'username นี้มีคนใช้แล้ว');
        if (existing && existing.user_id === actor.user_id && role !== ROLE.BRAND_MANAGER) {
          throw new HubError('self', 'เปลี่ยนบทบาทของตัวเองไม่ได้ (กันล็อกตัวเองออกจากหน้าตั้งค่า)');
        }
        if (existing && existing.user_id === actor.user_id && existing.username && uname !== existing.username) {
          throw new HubError('self', 'เปลี่ยน username ของตัวเองไม่ได้ (กันล็อกตัวเองออกจากระบบ) ให้ผู้จัดการแบรนด์คนอื่นแก้ให้');
        }
        if (existing) { existing.name = name.trim(); existing.role = role; existing.username = uname; }
        else if (!user_id) db.users.push({ user_id: newId('u'), name: name.trim(), role, username: uname });
        persist();
      },
      deleteUser(actor, user_id) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        if (user_id === actor.user_id) throw new HubError('self', 'ลบผู้ใช้ที่กำลังใช้งานอยู่ไม่ได้');
        if (db.content_items.some(i => i.assignee_id === user_id)) throw new HubError('in_use', 'ผู้ใช้นี้ยังมีงานรับผิดชอบอยู่ ลบไม่ได้');
        db.users = db.users.filter(u => u.user_id !== user_id);
        persist();
      },
      setTarget(actor, brand_id, format_id, month, target_count) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        if (!BRAND_IDS.includes(brand_id) || !db.formats.some(f => f.format_id === format_id) || !/^\d{4}-\d{2}$/.test(month))
          throw new HubError('target_invalid', 'ข้อมูลเป้าไม่ครบ');
        const n = Number(target_count);
        if (!Number.isInteger(n) || n < 0) throw new HubError('target_invalid', 'จำนวนเป้าต้องเป็นจำนวนเต็ม ≥ 0');
        const t = db.monthly_targets.find(x => x.brand_id === brand_id && x.format_id === format_id && x.month === month);
        if (t) t.target_count = n; else db.monthly_targets.push({ brand_id, format_id, month, target_count: n });
        persist();
      },
      deleteTarget(actor, brand_id, format_id, month) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์');
        db.monthly_targets = db.monthly_targets.filter(x => !(x.brand_id === brand_id && x.format_id === format_id && x.month === month));
        persist();
      },

      // ---- export / import (FR-08)
      exportJson() { ensure(); return JSON.stringify(Object.assign({ exported_at: nowIso() }, db), null, 2); },
      /** Replace the whole DB (brand_manager only). Login usernames of existing staff are kept so nobody is locked out. */
      importJson(actor, text) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์ Import ได้');
        let parsed;
        try { parsed = JSON.parse(text); } catch (e) { throw new HubError('import_invalid', 'ไฟล์ JSON ไม่ถูกต้อง'); }
        const next = normalizeDb(parsed, true);
        const old = db.users;
        next.users.forEach(u => {
          const prev = old.find(o => o.user_id === u.user_id);
          u.username = normalizeUsername(u.username || (prev && prev.username) || '');
          if (u.username && !isValidUsername(u.username)) u.username = '';
        });
        old.filter(o => o.username && !next.users.some(u => u.user_id === o.user_id)).forEach(o => {
          if (!next.users.some(u => u.username === o.username)) next.users.push(Object.assign({}, o));
        });
        const seen = {};
        next.users.forEach(u => { if (u.username) { if (seen[u.username]) u.username = ''; else seen[u.username] = true; } });
        db = next;
        persist();
        return db.content_items.length;
      },
      exportCsv() { ensure(); return itemsToCsv(db.content_items); },
      /** Upsert content_items by content_id. Users/formats must already exist. */
      importCsv(actor, text) {
        ensure();
        if (!Rules.canManageSettings(actor)) throw new HubError('forbidden', 'เฉพาะผู้จัดการแบรนด์ Import ได้');
        const rows = parseCsv(text);
        if (!rows.length || rows[0].join(',') !== CSV_COLUMNS.join(',')) {
          throw new HubError('import_invalid', 'หัวคอลัมน์ CSV ไม่ตรงรูปแบบ (ใช้ไฟล์ที่ Export จากระบบนี้)');
        }
        const items = rows.slice(1).filter(r => r.some(c => c !== '')).map((r, idx) => {
          const o = {}; CSV_COLUMNS.forEach((c, i) => { o[c] = r[i] === undefined ? '' : r[i]; });
          o.revision_count = Number(o.revision_count) || 0;
          o.posted_at = o.posted_at || null;
          o.file_links = o.file_links ? o.file_links.split(' ; ').map(s => {
            const p = s.split(' | '); return { url: p[1] || p[0], label: p[0], added_by: '', added_at: '' };
          }) : [];
          checkItemShape(o, 'แถวที่ ' + (idx + 2));
          if (!o.content_id) o.content_id = newId('ci');
          if (!o.created_at) o.created_at = nowIso();
          return o;
        });
        items.forEach(it => {
          if (!db.users.some(u => u.user_id === it.assignee_id)) throw new HubError('import_invalid', 'ไม่พบผู้รับผิดชอบ ' + it.assignee_id + ' ในระบบ');
          if (!db.formats.some(f => f.format_id === it.format_id)) throw new HubError('import_invalid', 'ไม่พบ Format ' + it.format_id + ' ในระบบ');
        });
        items.forEach(it => {
          const i = db.content_items.findIndex(x => x.content_id === it.content_id);
          if (i >= 0) db.content_items[i] = it; else db.content_items.push(it);
        });
        persist();
        return items.length;
      },

      seed(seedFn) { db = normalizeDb(seedFn(today()), true); persist(); },
      /** Replace in-memory data with a trusted snapshot (e.g. from the server). */
      loadSnapshot(obj) { db = normalizeDb(obj, false); persist(); },
      isEmpty() { ensure(); return db.users.length === 0; },
    };
    return api;
  }

  // ---------------------------------------------------------------------------
  // Shape checks for imports
  // ---------------------------------------------------------------------------
  function checkItemShape(o, where) {
    const bad = (m) => { throw new HubError('import_invalid', (where ? where + ': ' : '') + m); };
    if (!o.title) bad('ไม่มี title');
    if (!BRAND_IDS.includes(o.brand_id)) bad('brand_id ไม่ถูกต้อง (' + o.brand_id + ')');
    if (!Object.values(PLATFORM).includes(o.platform)) bad('platform ไม่ถูกต้อง (' + o.platform + ')');
    if (!STATUS_ORDER.includes(o.status)) bad('status ไม่ถูกต้อง (' + o.status + ')');
    if (!parseDateStr(o.due_date)) bad('due_date ต้องเป็น YYYY-MM-DD');
    if (!Array.isArray(o.file_links)) bad('file_links ต้องเป็น array');
    o.file_links.forEach(l => { if (!Rules.isValidUrl(l.url)) bad('ลิงก์ไม่ถูกต้อง (' + l.url + ')'); });
  }

  function normalizeDb(d, strict) {
    const need = ['users', 'formats', 'content_items', 'status_logs', 'monthly_targets'];
    if (!d || typeof d !== 'object' || need.some(k => !Array.isArray(d[k]))) {
      throw new HubError('import_invalid', 'รูปแบบไฟล์ไม่ถูกต้อง (ขาด ' + need.filter(k => !d || !Array.isArray(d[k])).join(', ') + ')');
    }
    if (strict) d.content_items.forEach((it, i) => checkItemShape(it, 'งานที่ ' + (i + 1)));
    return {
      schema_version: SCHEMA_VERSION,
      brands: BRANDS.map(b => ({ brand_id: b.brand_id, name: b.name })),
      users: d.users.map(u => { const x = Object.assign({}, u, { username: normalizeUsername(u.username) }); delete x.email; return x; }), formats: d.formats, content_items: d.content_items,
      status_logs: d.status_logs, monthly_targets: d.monthly_targets,
    };
  }

  // ---------------------------------------------------------------------------
  // CSV (RFC 4180-ish)
  // ---------------------------------------------------------------------------
  const CSV_COLUMNS = Object.freeze(['content_id', 'title', 'brand_id', 'platform', 'format_id', 'assignee_id',
    'due_date', 'status', 'file_links', 'caption', 'revision_count', 'reply_note', 'posted_at', 'created_at']);

  function csvCell(v) {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function itemsToCsv(items) {
    const lines = [CSV_COLUMNS.join(',')];
    items.forEach(it => {
      lines.push(CSV_COLUMNS.map(c => c === 'file_links'
        ? csvCell(it.file_links.map(l => l.label + ' | ' + l.url).join(' ; '))
        : csvCell(it[c])).join(','));
    });
    return '\uFEFF' + lines.join('\r\n'); // BOM so Excel reads Thai correctly
  }
  function parseCsv(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const rows = []; let row = []; let cell = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') q = false;
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const ContentHub = {
    STATUS, STATUS_ORDER, STATUS_LABEL, ROLE, ROLE_LABEL, PLATFORM, PLATFORM_LABEL,
    BRANDS, ACTION, ACTION_LABEL, ACTION_TARGET, DUE_SOON_DAYS, STORAGE_KEY, CSV_COLUMNS,
    Rules, HubError, createStore, memoryAdapter, localStorageAdapter, genId,
    util: { todayStr, toDateStr, parseDateStr, addDays, daysBetween, parseCsv, normalizeUsername, isValidUsername },
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = ContentHub;
  root.ContentHub = ContentHub;
})(typeof window !== 'undefined' ? window : globalThis);
