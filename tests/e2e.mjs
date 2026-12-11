// Kiểm thử giao diện từ đầu đến cuối bằng trình duyệt thật (Playwright).
// node tests/e2e.mjs  -> ảnh chụp lưu trong tests/screens/
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';

const require = createRequire(import.meta.url);
const { chromium } = require(execSync('npm root -g').toString().trim() + '/playwright');
const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const SHOTS = new URL('./screens/', import.meta.url).pathname;
const TPL = new URL('../public/templates/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const server = spawn('node', ['tests/dev-server.mjs', String(PORT)], { cwd: new URL('..', import.meta.url).pathname, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((res) => server.stdout.once('data', res));

const errors = [];
const browser = await chromium.launch();
async function ctx(width, height, mobile = false) {
  const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile, hasTouch: mobile, acceptDownloads: true });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(`[pageerror ${width}] ${e.message}`));
  p.on('console', (m) => {
    if (m.type() === 'error' && !/fonts\.g|gsi\/client|ERR_|Failed to load resource/.test(m.text())) errors.push(`[console ${width}] ${m.text()}`);
  });
  return p;
}
const shot = (p, name, full = true) => p.screenshot({ path: `${SHOTS}${name}.png`, fullPage: full });
const settle = (p) => p.waitForTimeout(500);
let step = 'start';
const log = (s) => { step = s; console.log('→', s); };

try {
  // ---------------- Giáo viên (máy tính 1366)
  const t = await ctx(1366, 900);
  log('trang đăng nhập');
  await t.goto(BASE + '/');
  await settle(t);
  await shot(t, '00-login-1366', false);
  await t.goto(BASE + '/__test/login?email=co.hoa@gmail.com');
  await t.waitForSelector('.nav');
  await settle(t);
  await shot(t, '01-teacher-dashboard-empty');

  log('tải danh sách lớp');
  await t.goto(BASE + '/#/lop');
  await t.waitForSelector('#import');
  let fc = t.waitForEvent('filechooser');
  await t.click('#import');
  await (await fc).setFiles(TPL + 'mau_danh_sach_lop.xlsx');
  await t.waitForSelector('.modal');
  await settle(t);
  await shot(t, '02-roster-preview', false);
  await t.click('.modal-actions .btn:not(.secondary)');
  await t.waitForSelector('#students table');
  await settle(t);
  await shot(t, '03-classes');

  log('tạo bài từ Word');
  await t.goto(BASE + '/#/bai-tap/moi');
  await t.waitForSelector('#pick');
  fc = t.waitForEvent('filechooser');
  await t.click('#pick');
  await (await fc).setFiles(TPL + 'mau_de_bai_tap.docx');
  await t.waitForSelector('#save');
  await settle(t);
  await shot(t, '04-import-preview-docx');
  await t.click('#save');
  await t.waitForSelector('#assign');
  await settle(t);
  await shot(t, '05-exercise-detail');

  log('tạo bài từ Excel');
  await t.goto(BASE + '/#/bai-tap/moi');
  await t.waitForSelector('#pick');
  fc = t.waitForEvent('filechooser');
  await t.click('#pick');
  await (await fc).setFiles(TPL + 'mau_de_bai_tap.xlsx');
  await t.waitForSelector('#save');
  await t.click('#save');
  await t.waitForSelector('#assign');

  log('sửa câu hỏi (trình soạn)');
  await t.click('[data-eq]');
  await t.waitForSelector('.modal #content');
  await settle(t);
  await shot(t, '06-question-editor', false);
  await t.click('.modal [data-x]');

  log('giao bài');
  await t.click('#assign');
  await t.waitForSelector('.modal input[data-g]');
  await settle(t);
  await shot(t, '07-assign-modal', false);
  await t.click('.modal-actions .btn:not(.secondary)');
  await t.waitForSelector('.table');
  await settle(t);

  // giao luôn bài Word (bài đầu tiên) cho lớp 8/6, cho làm 2 lần
  await t.goto(BASE + '/#/bai-tap');
  await t.waitForSelector('#list .task');
  await shot(t, '08-exercise-bank');
  const links = await t.$$eval('#list a.task', (as) => as.map((a) => a.getAttribute('href')));
  await t.goto(BASE + '/' + links[links.length - 1]);
  await t.waitForSelector('#assign');
  await t.click('#assign');
  await t.waitForSelector('.modal input[data-g]');
  await t.fill('.modal [name=max_attempts]', '2');
  await t.click('.modal-actions .btn:not(.secondary)');
  await t.waitForSelector('.table');

  // ---------------- Học sinh (điện thoại 375)
  log('học sinh: trang chủ');
  const s = await ctx(375, 812, true);
  await s.goto(BASE + '/__test/login?email=an.nguyen@gmail.com');
  await s.waitForSelector('.hello');
  await settle(s);
  await shot(s, '10-student-home-375');
  log('học sinh: bắt đầu làm');
  const startBtns = await s.$$('[data-start]');
  await startBtns[startBtns.length - 1].click();
  await s.waitForSelector('.modal');
  await s.click('.modal-actions .btn:not(.secondary)');
  await s.waitForSelector('#submit');
  await settle(s);
  await shot(s, '11-student-exam-375', false);
  // trả lời: chọn A cho mọi câu trắc nghiệm đầu tiên, Đúng cho Đ/S, nhập số, viết tự luận
  for (const card of await s.$$('.qcard')) {
    const opt = await card.$('.opt');
    if (opt) await opt.click();
    for (const b of await card.$$('[data-tf][data-v="1"]')) await b.click();
    const inp = await card.$('input[data-text]');
    if (inp) await inp.fill('331,2');
    const ta = await card.$('textarea[data-text]');
    if (ta) await ta.fill('Khí hậu nhiệt đới gió mùa ẩm: nóng, mưa nhiều, độ ẩm cao.');
  }
  await s.waitForFunction(() => /Đã lưu lúc/.test(document.querySelector('#save')?.textContent || ''), null, { timeout: 8000 });
  await shot(s, '12-student-exam-answered-375');
  log('học sinh: nộp bài');
  await s.click('#submit');
  await s.waitForSelector('.modal');
  await s.click('.modal-actions .btn:not(.secondary)');
  await s.waitForSelector('.result-hero');
  await settle(s);
  await shot(s, '13-student-result-375');
  await s.goto(BASE + '/#/lich-su');
  await s.waitForSelector('.chart, .empty');
  await settle(s);
  await shot(s, '14-student-history-375');
  await s.goto(BASE + '/#/');
  await s.waitForSelector('.hello');
  await settle(s);
  await shot(s, '15-student-home-after-375');

  // ---------------- Giáo viên: điểm, phân tích, chấm tự luận, xuất Excel
  log('GV: bảng điểm');
  await t.goto(BASE + '/#/giao-bai');
  await t.waitForSelector('#list tr.clickable');
  await shot(t, '20-assignments');
  const rows = await t.$$('#list tr.clickable');
  await rows[0].click();
  await t.waitForSelector('#export');
  await settle(t);
  await shot(t, '21-gradebook');
  const dl = t.waitForEvent('download');
  await t.click('#export');
  const file = await (await dl).path();
  const head = readFileSync(file).subarray(0, 2).toString();
  if (head !== 'PK') throw new Error('File Excel xuất ra không hợp lệ');
  console.log('   xuất Excel OK:', (await (await dl).suggestedFilename()));
  log('GV: phân tích');
  await t.click('[data-tab="phan-tich"]');
  await t.waitForSelector('.dist, .empty');
  await settle(t);
  await shot(t, '22-analysis');
  log('GV: chấm tự luận');
  await t.goto(BASE + '/#/cham-bai');
  await t.waitForSelector('tr.clickable');
  await shot(t, '23-essays');
  await t.click('tr.clickable');
  await t.waitForSelector('[data-points]');
  await t.fill('[data-points]', '1');
  await t.fill('textarea[data-comment]', 'Em trình bày đúng ý chính, cần thêm ví dụ.');
  await shot(t, '24-grading', false);
  await t.click('#save');
  await t.waitForFunction(() => document.querySelector('.result-hero') && !document.querySelector('.result-hero.wait'), null, { timeout: 8000 });
  await settle(t);
  await shot(t, '25-graded');
  await t.goto(BASE + '/#/');
  await t.waitForSelector('.stat');
  await settle(t);
  await shot(t, '26-teacher-dashboard');
  await t.goto(BASE + '/#/mon-hoc');
  await t.waitForSelector('.subject-card');
  await shot(t, '27-subjects');

  // ---------------- Giáo viên trên điện thoại
  log('GV trên điện thoại');
  const tm = await ctx(375, 812, true);
  await tm.goto(BASE + '/__test/login?email=co.hoa@gmail.com');
  await tm.waitForSelector('.stat');
  await settle(tm);
  await shot(tm, '30-teacher-dashboard-375');
  await tm.goto(BASE + '/#/giao-bai');
  await tm.waitForSelector('#list');
  await settle(tm);
  await shot(tm, '31-teacher-assignments-375');

  // ---------------- Học sinh trên máy tính
  const sd = await ctx(1366, 900);
  await sd.goto(BASE + '/__test/login?email=binh.tran@gmail.com');
  await sd.waitForSelector('.hello');
  await settle(sd);
  await shot(sd, '40-student-home-1366');
  console.log('\nHOÀN TẤT. Lỗi trình duyệt:', errors.length ? '\n' + errors.join('\n') : 'không có');
} catch (e) {
  console.error(`\nTHẤT BẠI ở bước "${step}":`, e.message);
  console.error('Lỗi trình duyệt:', errors.join('\n'));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.kill();
}
