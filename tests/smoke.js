// UI smoke test with Playwright (dev only). Run: PW=<playwright path> node tests/smoke.js <html> <shotdir>
const { chromium } = require(process.env.PW || 'playwright');
const html = process.argv[2], dir = process.argv[3] || '/tmp/shots';
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('file://' + html);
  await p.screenshot({ path: dir + '/1-board.png' });
  await p.click('.card[data-open="ci_sample_1"]'); await p.screenshot({ path: dir + '/2-modal-creator.png' });
  await p.fill('#link-url', 'drive.google.com/x'); await p.click('#link-add');
  const linkErr = await p.textContent('#link-err');
  await p.keyboard.press('Escape');
  await p.selectOption('#user-select', 'u_head_1');
  await p.click('.card[data-open="ci_sample_2"]'); await p.click('#show-revise'); await p.click('#do-revise');
  const reviseErr = await p.textContent('#revise-err');
  await p.fill('#revise-note', 'ปรับเสียงพากย์'); await p.click('#do-revise');
  await p.screenshot({ path: dir + '/3-after-revise.png' });
  await p.keyboard.press('Escape');
  await p.click('[data-view="calendar"]'); await p.screenshot({ path: dir + '/4-cal.png' });
  await p.selectOption('#user-select', 'u_manager_1'); await p.click('[data-view="settings"]'); await p.screenshot({ path: dir + '/5-settings.png' });
  await p.selectOption('#user-select', 'u_viewer_1'); await p.click('[data-view="board"]');
  const viewerNewBtn = !!(await p.$('#btn-new'));
  console.log(JSON.stringify({ errs, linkErr, reviseErr, viewerNewBtn }));
  await b.close();
})();
