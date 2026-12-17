/* Sample data (dates relative to today so overdue / due-soon always show).
 * Staff names are placeholders. Format names are placeholders until OQ-03 is answered.
 */
(function (root) {
  'use strict';
  function sampleData(today) {
    const { addDays } = root.ContentHub.util;
    const iso = (d, h) => d + 'T' + (h || '10') + ':00:00.000Z';
    const users = [
      { user_id: 'u_creator_1', name: 'ครีเอเตอร์ A (ตัวอย่าง)', role: 'mkt_creator' },
      { user_id: 'u_creator_2', name: 'ครีเอเตอร์ B (ตัวอย่าง)', role: 'mkt_creator' },
      { user_id: 'u_head_1', name: 'หัวหน้าทีม (ตัวอย่าง)', role: 'mkt_head' },
      { user_id: 'u_manager_1', name: 'ผู้จัดการแบรนด์ (ตัวอย่าง)', role: 'brand_manager' },
      { user_id: 'u_viewer_1', name: 'ผู้ชม (ตัวอย่าง)', role: 'viewer' },
    ];
    const formats = [
      { format_id: 'fmt_sample_1', name: 'Format ตัวอย่าง 1' },
      { format_id: 'fmt_sample_2', name: 'Format ตัวอย่าง 2' },
      { format_id: 'fmt_sample_3', name: 'Format ตัวอย่าง 3' },
    ];
    let n = 0;
    const item = (title, brand_id, platform, format_id, assignee_id, dueOffset, status, extra) => Object.assign({
      content_id: 'ci_sample_' + (++n),
      title, brand_id, platform, format_id, assignee_id,
      due_date: addDays(today, dueOffset),
      status, file_links: [], caption: '', revision_count: 0, reply_note: '', posted_at: null,
      created_at: iso(addDays(today, -14)),
    }, extra || {});
    const link = (label, url) => ({ url, label, added_by: 'u_creator_1', added_at: iso(addDays(today, -5)) });

    const items = [
      // Quickwash
      item('QW โปรต้นเดือน', 'qw', 'facebook', 'fmt_sample_1', 'u_creator_1', -3, 'in_progress',
        { revision_count: 1, reply_note: 'ปรับข้อความหัวให้สั้นลง', file_links: [link('Artwork (Canva)', 'https://www.canva.com/design/sample-qw-1')] }),
      item('QW รีวิวลูกค้าแบบไม่ระบุตัวตน', 'qw', 'tiktok', 'fmt_sample_2', 'u_creator_1', 1, 'head_review',
        { file_links: [link('วิดีโอ draft (Drive)', 'https://drive.google.com/file/d/sample-qw-2')] }),
      item('QW Tips ดูแลผ้า', 'qw', 'instagram', 'fmt_sample_3', 'u_creator_2', 5, 'idea'),
      item('QW ประกาศเวลาเปิดสาขา', 'qw', 'facebook', 'fmt_sample_1', 'u_creator_2', -6, 'posted',
        { posted_at: iso(addDays(today, -7)), file_links: [link('Final', 'https://drive.google.com/file/d/sample-qw-4')] }),
      item('QW Carousel ขั้นตอนใช้งาน', 'qw', 'instagram', 'fmt_sample_2', 'u_creator_1', 9, 'manager_review'),
      // Lodon Wash & GO
      item('WAG เปิดตัวแคมเปญปลายปี', 'wag', 'facebook', 'fmt_sample_1', 'u_creator_2', -1, 'manager_review',
        { file_links: [link('Key visual', 'https://www.canva.com/design/sample-wag-1')] }),
      item('WAG Before/After', 'wag', 'tiktok', 'fmt_sample_2', 'u_creator_2', 2, 'approved'),
      item('WAG แนะนำแพ็กเกจ', 'wag', 'instagram', 'fmt_sample_3', 'u_creator_1', 12, 'in_progress'),
      item('WAG ขอบคุณลูกค้า', 'wag', 'facebook', 'fmt_sample_1', 'u_creator_1', -10, 'posted',
        { posted_at: iso(addDays(today, -9)) }),
      // JetX by Lodon (Moto)
      item('JetX รีวิวล้างมอเตอร์ไซค์', 'jetx_moto', 'tiktok', 'fmt_sample_2', 'u_creator_1', -2, 'head_review',
        { file_links: [link('วิดีโอ (Lark)', 'https://www.larksuite.com/file/sample-jetx-1')] }),
      item('JetX Repost กิจกรรมสาขา', 'jetx_moto', 'facebook', 'fmt_sample_1', 'u_creator_2', 0, 'approved'),
      item('JetX Short clip เคลือบสี', 'jetx_moto', 'instagram', 'fmt_sample_3', 'u_creator_2', 3, 'in_progress'),
      item('JetX ไอเดียชาเลนจ์', 'jetx_moto', 'tiktok', 'fmt_sample_2', 'u_creator_1', 15, 'idea'),
      item('JetX ภาพสาขาใหม่', 'jetx_moto', 'facebook', 'fmt_sample_1', 'u_creator_2', -4, 'posted',
        { posted_at: iso(addDays(today, -2)) }), // posted late (BR-09 demo)
    ];
    const logs = items.map(i => ({ content_id: i.content_id, from_status: null, to_status: 'idea', by_user_id: i.assignee_id, at: i.created_at, note: 'สร้างงาน (ข้อมูลตัวอย่าง)' }));
    logs.push({ content_id: 'ci_sample_1', from_status: 'head_review', to_status: 'in_progress', by_user_id: 'u_head_1', at: iso(addDays(today, -4)), note: 'ปรับข้อความหัวให้สั้นลง' });

    // monthly_targets left empty on purpose: real numbers per Format are not known yet (OQ-03).
    return { users, formats, content_items: items, status_logs: logs, monthly_targets: [] };
  }
  root.ContentHubSeed = sampleData;
})(typeof window !== 'undefined' ? window : globalThis);
