// Giao diện giáo viên
import {
  esc, rich, html, typeset, toast, modal, confirmBox, fmtScore, fmtDate, fmtShort, fmtNum, relTime,
  toLocalInput, fromLocalInput, download, safeFileName, scoreClass, scoreChart, $, $$,
} from './ui.js';
import { get, post, put, del, api } from './api.js';
import { TYPE_LABELS, LETTERS, normalizeQuestion } from '../lib/questions.js';
import { parseExerciseXlsx, parseExerciseDocx, parseRosterXlsx } from '../lib/importer.js';
import { writeXlsx } from '../lib/xlsx.js';
import { questionPreview, resultCard, resultHero, navClass, typeBadge } from './qview.js';
import { updatePendingBadge, go } from './app.js';

const COLORS = ['#10b981', '#3b82f6', '#8b5cf6', '#f97316', '#ef4444', '#ec4899', '#14b8a6', '#eab308', '#6366f1', '#0ea5e9', '#84cc16', '#64748b'];
const ICONS = ['🌏', '📐', '🔭', '⚗️', '🧬', '📖', '🏛️', '🇬🇧', '💻', '🎨', '🎵', '⚽', '🧮', '🗺️', '📘', '🌱', '🔬', '✏️'];
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const windowBadge = (w) =>
  ({ open: '<span class="badge ok">Đang mở</span>', upcoming: '<span class="badge gray">Chưa mở</span>', closed: '<span class="badge bad">Đã đóng</span>' })[w] || '';

function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.multiple = multiple;
    inp.onchange = () => resolve(multiple ? [...inp.files] : inp.files[0] || null);
    inp.click();
  });
}

// Thu nhỏ ảnh lớn trước khi tải lên (giữ tối đa 1600px)
async function prepareImage(blob) {
  if (blob.type === 'image/svg+xml' || blob.type === 'image/gif') return blob;
  try {
    const bmp = await createImageBitmap(blob);
    const max = 1600;
    if (blob.size < 700_000 && bmp.width <= max && bmp.height <= max) return blob;
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob((b) => res(b || blob), 'image/jpeg', 0.85));
  } catch {
    return blob;
  }
}

async function uploadImage(blob) {
  const b = await prepareImage(blob);
  const r = await api('POST', '/api/teacher/media', b, { contentType: b.type });
  return r.key;
}

// ================================================================ Tổng quan
async function dashboard(main) {
  const d = await get('/api/teacher/dashboard');
  updatePendingBadge(d.pending_essays);
  const noClass = !d.classes.length;
  main.innerHTML = `
    <div class="page-head"><h1>👋 Chào cô!</h1>
      <div class="row"><a class="btn secondary" href="#/bai-tap/moi">＋ Tạo bài tập</a><a class="btn" href="#/bai-tap">📤 Giao bài</a></div></div>
    ${noClass ? `<div class="card" style="margin-bottom:14px"><h2>Bắt đầu trong 3 bước</h2>
      <ol style="margin:0;padding-left:20px;line-height:2">
        <li><a href="#/lop"><b>Tải danh sách lớp</b></a> (Excel: Lớp | Họ và tên | Gmail)</li>
        <li><a href="#/bai-tap/moi"><b>Tạo bài tập</b></a> từ file Excel hoặc Word theo mẫu</li>
        <li>Mở bài tập và bấm <b>Giao bài</b> cho các lớp</li></ol></div>` : ''}
    <div class="grid stats">
      <a class="stat c1" href="#/giao-bai"><div class="v">${d.open_assignments}</div><div class="l">Bài đang mở</div></a>
      <a class="stat c4" href="#/cham-bai"><div class="v">${d.pending_essays}</div><div class="l">Bài tự luận chờ chấm</div></a>
      <a class="stat c3" href="#/lop"><div class="v">${d.students}</div><div class="l">Học sinh</div></a>
      <a class="stat c2" href="#/bai-tap"><div class="v">${d.exercises}</div><div class="l">Bài tập trong kho</div></a>
    </div>
    <div class="grid cols-2" style="margin-top:14px">
      <div class="card"><h3>📊 Điểm trung bình theo lớp</h3>
        ${d.classes.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Lớp</th><th class="num">Sĩ số</th><th class="num">Bài đã giao</th><th class="num">Điểm TB</th></tr></thead><tbody>
          ${d.classes.map((c) => `<tr class="clickable" data-href="#/lop?c=${c.id}"><td><b>${esc(c.name)}</b></td><td class="num">${c.student_count}</td><td class="num">${c.assignment_count}</td>
            <td class="num"><span class="badge ${scoreClass(c.avg_score)}">${fmtScore(c.avg_score)}</span></td></tr>`).join('')}
        </tbody></table></div>` : '<div class="empty small">Chưa có lớp nào.</div>'}</div>
      <div class="card"><h3>🕒 Bài nộp gần đây</h3>
        ${d.recent.length ? d.recent.map((r) => `<a class="row between" href="#/bai-lam/${r.id}" style="padding:8px 0;border-bottom:1px solid var(--line);color:inherit;flex-wrap:nowrap">
          <div style="min-width:0"><b>${esc(r.full_name)}</b> <span class="muted small">${esc(r.class_name)}</span><div class="small muted">${esc(r.title)} · ${fmtShort(r.submitted_at)}</div></div>
          <span class="badge ${r.status === 'pending_essay' ? 'warn' : scoreClass(r.total_score)}">${fmtScore(r.total_score)}${r.status === 'pending_essay' ? ' ⏳' : ''}</span></a>`).join('') : '<div class="empty small">Chưa có bài nộp.</div>'}
      </div>
    </div>`;
  $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
}

// ================================================================ Môn học
function subjectForm(s = {}) {
  let color = s.color || COLORS[0];
  let icon = s.icon || '📘';
  const el = html(`<div class="stack">
    <label class="field"><span>Tên môn học</span><input class="input" name="name" maxlength="60" value="${esc(s.name || '')}" placeholder="Ví dụ: Lịch sử"></label>
    <div><div style="font-weight:600;margin-bottom:6px">Màu</div><div class="color-pick">${COLORS.map((c) => `<button type="button" data-c="${c}" style="background:${c}" class="${c === color ? 'on' : ''}"></button>`).join('')}</div></div>
    <div><div style="font-weight:600;margin-bottom:6px">Biểu tượng</div><div class="emoji-pick">${ICONS.map((i) => `<button type="button" data-i="${i}" class="${i === icon ? 'on' : ''}">${i}</button>`).join('')}</div>
      <input class="input" name="icon" maxlength="8" value="${esc(icon)}" style="margin-top:8px;max-width:140px" title="Có thể dán biểu tượng khác"></div>
  </div>`);
  el.addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]');
    if (c) {
      color = c.dataset.c;
      $$('[data-c]', el).forEach((b) => b.classList.toggle('on', b === c));
    }
    const i = e.target.closest('[data-i]');
    if (i) {
      icon = i.dataset.i;
      el.querySelector('[name=icon]').value = icon;
      $$('[data-i]', el).forEach((b) => b.classList.toggle('on', b === i));
    }
  });
  el.getValue = () => ({ name: el.querySelector('[name=name]').value.trim(), color, icon: el.querySelector('[name=icon]').value.trim() || icon });
  return el;
}

async function subjects(main) {
  const { subjects: list } = await get('/api/teacher/subjects');
  main.innerHTML = `
    <div class="page-head"><h1>🎨 Môn học</h1><button class="btn" id="add">＋ Thêm môn học</button></div>
    <p class="muted">Cô có thể thêm bất kỳ môn nào. Mỗi môn có màu và biểu tượng riêng để học sinh dễ nhận biết.</p>
    <div class="grid cols-3">${list
      .map((s) => `<div class="card subject-card"><div class="subject-icon" style="--c:${esc(s.color)}">${esc(s.icon)}</div>
        <div style="flex:1;min-width:0"><b>${esc(s.name)}</b><div class="small muted">${s.exercise_count} bài tập</div></div>
        <button class="icon-btn" data-edit="${s.id}" title="Sửa">✏️</button><button class="icon-btn" data-del="${s.id}" title="Xóa">🗑️</button></div>`)
      .join('')}</div>`;
  $('#add', main).onclick = async () => {
    const f = subjectForm();
    const ok = await modal({
      title: 'Thêm môn học', body: f,
      actions: [{ label: 'Hủy', cls: 'secondary' }, { label: 'Lưu', onClick: async () => { await post('/api/teacher/subjects', f.getValue()); return true; } }],
    });
    if (ok) { toast('Đã thêm môn học', 'ok'); subjects(main); }
  };
  $$('[data-edit]', main).forEach((b) => (b.onclick = async () => {
    const s = list.find((x) => String(x.id) === b.dataset.edit);
    const f = subjectForm(s);
    const ok = await modal({
      title: 'Sửa môn học', body: f,
      actions: [{ label: 'Hủy', cls: 'secondary' }, { label: 'Lưu', onClick: async () => { await put(`/api/teacher/subjects/${s.id}`, f.getValue()); return true; } }],
    });
    if (ok) { toast('Đã lưu', 'ok'); subjects(main); }
  }));
  $$('[data-del]', main).forEach((b) => (b.onclick = async () => {
    const s = list.find((x) => String(x.id) === b.dataset.del);
    if (!(await confirmBox(`Xóa môn "${s.name}"?`, { ok: 'Xóa', danger: true }))) return;
    try { await del(`/api/teacher/subjects/${s.id}`); toast('Đã xóa', 'ok'); subjects(main); } catch (e) { toast(e.message, 'bad'); }
  }));
}

// ================================================================ Lớp & học sinh
async function classes(main, params, query) {
  const { classes: list } = await get('/api/teacher/classes');
  let current = query.get('c') ? Number(query.get('c')) : list[0]?.id;
  if (!list.some((c) => c.id === current)) current = list[0]?.id;
  main.innerHTML = `
    <div class="page-head"><h1>👩‍🎓 Lớp & học sinh</h1>
      <div class="row"><a class="btn secondary small" href="/templates/mau_danh_sach_lop.xlsx" download>⬇ File mẫu</a>
      <button class="btn" id="import">📥 Tải danh sách lớp (Excel)</button></div></div>
    <div class="alert info small" style="margin-bottom:14px">Học sinh đăng nhập bằng đúng Gmail trong danh sách. Tải lại file sẽ cập nhật họ tên/lớp, <b>không</b> xóa kết quả làm bài cũ.</div>
    ${list.length ? `<div class="chips" id="cls">${list.map((c) => `<button class="chip ${c.id === current ? 'active' : ''}" data-c="${c.id}">${esc(c.name)} <span class="small" style="opacity:.75">(${c.student_count})</span></button>`).join('')}
      <button class="chip" id="addClass">＋ Lớp</button></div>
      <div id="students" style="margin-top:14px"></div>`
      : `<div class="card empty"><div class="big">🏫</div><p>Chưa có lớp nào. Hãy tải danh sách lớp từ file Excel.</p><button class="btn secondary" id="addClass">＋ Tạo lớp thủ công</button></div>`}`;

  $('#import', main).onclick = () => importRoster(() => classes(main, params, query));
  $('#addClass', main).onclick = async () => {
    const body = html(`<div class="form-grid"><label class="field"><span>Tên lớp</span><input class="input" name="name" placeholder="Ví dụ: 9/1"></label>
      <label class="field"><span>Năm học</span><input class="input" name="year" placeholder="2026-2027"></label></div>`);
    const id = await modal({ title: 'Thêm lớp', body, actions: [{ label: 'Hủy', cls: 'secondary' }, { label: 'Lưu', onClick: async () => (await post('/api/teacher/classes', { name: body.querySelector('[name=name]').value, school_year: body.querySelector('[name=year]').value })).id }] });
    if (id) location.hash = `#/lop?c=${id}`;
  };
  $$('[data-c]', main).forEach((b) => (b.onclick = () => history.replaceState(null, '', `#/lop?c=${b.dataset.c}`) || ((current = Number(b.dataset.c)), $$('[data-c]', main).forEach((x) => x.classList.toggle('active', x === b)), drawStudents())));

  async function drawStudents() {
    const box = $('#students', main);
    if (!box || !current) return;
    const cls = list.find((c) => c.id === current);
    box.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    const { students } = await get(`/api/teacher/classes/${current}/students`);
    box.innerHTML = `<div class="card"><div class="row between" style="margin-bottom:10px"><h2 style="margin:0">Lớp ${esc(cls.name)} <span class="muted small">· ${students.filter((s) => s.active).length} học sinh</span></h2>
      <div class="row"><button class="btn small secondary" id="addSt">＋ Học sinh</button><button class="btn small ghost" id="editCls">Sửa lớp</button></div></div>
      ${students.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Họ và tên</th><th class="hide-sm">Gmail</th><th class="num">Bài đã nộp</th><th class="hide-sm">Đăng nhập gần nhất</th><th></th></tr></thead><tbody>
      ${students.map((s, i) => `<tr><td class="muted">${i + 1}</td><td><a href="#/hoc-sinh/${s.id}"><b>${esc(s.full_name)}</b></a>${s.active ? '' : ' <span class="badge gray">Đã khóa</span>'}<div class="small muted" style="display:none" data-sm>${esc(s.email)}</div></td>
        <td class="hide-sm small">${esc(s.email)}</td><td class="num">${s.attempt_count}</td><td class="hide-sm small muted">${s.last_login_at ? fmtShort(s.last_login_at) : 'Chưa'}</td>
        <td class="nowrap"><button class="icon-btn" data-es="${s.id}" title="Sửa">✏️</button><button class="icon-btn" data-ds="${s.id}" title="Xóa">🗑️</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty small">Lớp chưa có học sinh.</div>'}</div>`;
    const stForm = (s = {}) => html(`<div class="form-grid">
      <label class="field"><span>Họ và tên</span><input class="input" name="full_name" value="${esc(s.full_name || '')}"></label>
      <label class="field"><span>Gmail</span><input class="input" name="email" type="email" value="${esc(s.email || '')}"></label>
      <label class="field"><span>Lớp</span><select class="input" name="class_id">${list.map((c) => `<option value="${c.id}" ${c.id === (s.class_id || current) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>
      ${s.id ? `<label class="check"><input type="checkbox" name="active" ${s.active ? 'checked' : ''}> Cho phép đăng nhập</label>` : ''}</div>`);
    const val = (f) => ({ full_name: f.querySelector('[name=full_name]').value, email: f.querySelector('[name=email]').value, class_id: Number(f.querySelector('[name=class_id]').value), active: f.querySelector('[name=active]') ? f.querySelector('[name=active]').checked : true });
    $('#addSt', box).onclick = async () => {
      const f = stForm();
      if (await modal({ title: 'Thêm học sinh', body: f, actions: [{ label: 'Hủy', cls: 'secondary' }, { label: 'Lưu', onClick: () => post('/api/teacher/students', val(f)).then(() => true) }] })) {
        toast('Đã thêm', 'ok');
        classes(main, params, new URLSearchParams(`c=${current}`));
      }
    };
    $('#editCls', box).onclick = async () => {
      const body = html(`<div class="form-grid"><label class="field"><span>Tên lớp</span><input class="input" name="name" value="${esc(cls.name)}"></label>
        <label class="field"><span>Năm học</span><input class="input" name="year" value="${esc(cls.school_year || '')}"></label></div>`);
      const r = await modal({ title: 'Sửa lớp', body, actions: [
        { label: 'Xóa lớp', cls: 'danger secondary', onClick: async () => { if (!(await confirmBox(`Xóa lớp ${cls.name}?`, { danger: true, ok: 'Xóa' }))) return false; await del(`/api/teacher/classes/${cls.id}`); return 'deleted'; } },
        { label: 'Hủy', cls: 'secondary' },
        { label: 'Lưu', onClick: () => put(`/api/teacher/classes/${cls.id}`, { name: body.querySelector('[name=name]').value, school_year: body.querySelector('[name=year]').value }).then(() => 'saved') },
      ] });
      if (r) classes(main, params, new URLSearchParams(r === 'deleted' ? '' : `c=${current}`));
    };
    $$('[data-es]', box).forEach((b) => (b.onclick = async () => {
      const s = students.find((x) => String(x.id) === b.dataset.es);
      const f = stForm(s);
      if (await modal({ title: 'Sửa học sinh', body: f, actions: [{ label: 'Hủy', cls: 'secondary' }, { label: 'Lưu', onClick: () => put(`/api/teacher/students/${s.id}`, val(f)).then(() => true) }] })) {
        toast('Đã lưu', 'ok');
        classes(main, params, new URLSearchParams(`c=${current}`));
      }
    }));
    $$('[data-ds]', box).forEach((b) => (b.onclick = async () => {
      const s = students.find((x) => String(x.id) === b.dataset.ds);
      const msg = s.attempt_count ? `${s.full_name} đã có bài làm, nên sẽ chỉ bị khóa đăng nhập (giữ lại kết quả). Tiếp tục?` : `Xóa ${s.full_name} khỏi danh sách?`;
      if (!(await confirmBox(msg, { danger: true, ok: s.attempt_count ? 'Khóa' : 'Xóa' }))) return;
      await del(`/api/teacher/students/${s.id}`);
      toast('Đã cập nhật', 'ok');
      drawStudents();
    }));
  }
  drawStudents();
}

async function importRoster(done) {
  const file = await pickFile('.xlsx');
  if (!file) return;
  let parsed;
  try {
    parsed = await parseRosterXlsx(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    return toast(e.message, 'bad');
  }
  const byClass = {};
  for (const r of parsed.rows) (byClass[r.class_name] ||= []).push(r);
  const body = `
    ${parsed.errors.length ? `<div class="alert bad"><b>${parsed.errors.length} dòng lỗi sẽ bị bỏ qua:</b><ul>${parsed.errors.slice(0, 15).map((e) => `<li>${esc(e.where)}: ${esc(e.message)}</li>`).join('')}</ul></div>` : ''}
    ${parsed.warnings.length ? `<div class="alert" style="margin-top:8px"><ul>${parsed.warnings.slice(0, 15).map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <p><b>${parsed.rows.length}</b> học sinh, <b>${Object.keys(byClass).length}</b> lớp: ${Object.entries(byClass).map(([c, l]) => `<span class="badge">${esc(c)}: ${l.length}</span>`).join(' ')}</p>
    <div class="table-wrap" style="max-height:340px;overflow:auto"><table class="table"><thead><tr><th>Lớp</th><th>Họ và tên</th><th>Gmail</th></tr></thead><tbody>
    ${parsed.rows.map((r) => `<tr><td>${esc(r.class_name)}</td><td>${esc(r.full_name)}</td><td class="small">${esc(r.email)}</td></tr>`).join('')}</tbody></table></div>`;
  const res = await modal({
    title: `Xem trước: ${file.name}`, body, wide: true,
    actions: [{ label: 'Hủy', cls: 'secondary' }, parsed.rows.length ? { label: `Lưu ${parsed.rows.length} học sinh`, onClick: () => post('/api/teacher/roster/import', { rows: parsed.rows }) } : null].filter(Boolean),
  });
  if (res && res.created !== undefined) {
    toast(`Đã thêm ${res.created}, cập nhật ${res.updated} học sinh${res.classes_created ? `, tạo ${res.classes_created} lớp mới` : ''}`, 'ok');
    done();
  }
}

// ================================================================ Kho bài tập
let exFilter = { subject: 'all', grade: '', q: '' };
async function exercises(main) {
  const [{ exercises: list }, { subjects: subs }] = await Promise.all([get('/api/teacher/exercises'), get('/api/teacher/subjects')]);
  main.innerHTML = `
    <div class="page-head"><h1>📚 Bài tập</h1><a class="btn" href="#/bai-tap/moi">＋ Tạo bài tập mới</a></div>
    <div class="card" style="margin-bottom:14px"><div class="chips" id="subs">
      <button class="chip" data-s="all">Tất cả</button>
      ${subs.map((s) => `<button class="chip" style="--c:${esc(s.color)}" data-s="${s.id}">${esc(s.icon)} ${esc(s.name)}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px"><select class="input" id="grade" style="max-width:160px"><option value="">Mọi khối</option>${[6, 7, 8, 9].map((g) => `<option value="${g}">Khối ${g}</option>`).join('')}</select>
      <input class="input" id="q" placeholder="🔍 Tìm theo tên bài, bài học..." style="flex:1;min-width:200px"></div></div>
    <div id="list"></div>`;
  $('#grade', main).value = exFilter.grade;
  $('#q', main).value = exFilter.q;
  const draw = () => {
    $$('[data-s]', main).forEach((b) => b.classList.toggle('active', b.dataset.s === String(exFilter.subject)));
    const kw = exFilter.q.toLowerCase();
    const items = list.filter((e) => (exFilter.subject === 'all' || String(e.subject_id) === String(exFilter.subject))
      && (!exFilter.grade || String(e.grade) === exFilter.grade)
      && (!kw || `${e.title} ${e.lesson || ''}`.toLowerCase().includes(kw)));
    $('#list', main).innerHTML = items.length ? `<div class="grid cols-2">${items.map((e) => `
      <a class="task" style="--c:${esc(e.color)};color:inherit" href="#/bai-tap/${e.id}"><div class="stripe"></div><div class="body">
        <span class="subj">${esc(e.icon)} ${esc(e.subject_name)}${e.grade ? ` · Khối ${e.grade}` : ''}</span>
        <div class="title">${esc(e.title)}</div>
        <div class="meta"><span>${e.lesson ? esc(e.lesson) : ''}</span><span>📝 ${e.question_count} câu</span><span>${e.assignment_count ? `📤 Đã giao ${e.assignment_count} lớp` : '<span class="badge gray">Chưa giao</span>'}</span></div>
      </div></a>`).join('')}</div>`
      : `<div class="card empty"><div class="big">📭</div><p>${list.length ? 'Không có bài tập phù hợp bộ lọc.' : 'Chưa có bài tập nào.'}</p><a class="btn" href="#/bai-tap/moi">＋ Tạo bài tập đầu tiên</a></div>`;
  };
  $$('[data-s]', main).forEach((b) => (b.onclick = () => ((exFilter.subject = b.dataset.s), draw())));
  $('#grade', main).onchange = (e) => ((exFilter.grade = e.target.value), draw());
  $('#q', main).oninput = (e) => ((exFilter.q = e.target.value), draw());
  draw();
}

// ================================================================ Tạo bài tập từ file
async function importExercise(main) {
  const { subjects: subs } = await get('/api/teacher/subjects');
  main.innerHTML = `
    <a class="back" href="#/bai-tap">← Kho bài tập</a>
    <div class="page-head"><h1>＋ Tạo bài tập mới</h1></div>
    <div class="card">
      <div class="dropzone" id="drop">
        <div style="font-size:40px">📄</div>
        <p><b>Chọn hoặc kéo thả file đề</b><br><span class="muted small">Excel (.xlsx) hoặc Word (.docx) soạn theo mẫu</span></p>
        <div class="row" style="justify-content:center"><button class="btn" id="pick">Chọn file đề</button></div>
        <p class="small muted" style="margin:12px 0 0">Đề Excel có ảnh? Chọn file đề <b>và</b> các file ảnh cùng lúc (giữ phím Ctrl).</p>
      </div>
      <div class="row" style="margin-top:14px;justify-content:center">
        <a class="btn secondary small" href="/templates/mau_de_bai_tap.xlsx" download>⬇ Mẫu Excel</a>
        <a class="btn secondary small" href="/templates/mau_de_bai_tap.docx" download>⬇ Mẫu Word</a>
        <button class="btn ghost small" id="blank">✏️ Hoặc soạn trực tiếp trên web</button>
      </div>
    </div>
    <div id="preview"></div>`;
  const handle = async (files) => {
    const docFile = files.find((f) => /\.(xlsx|docx)$/i.test(f.name));
    if (!docFile) return toast('Hãy chọn file .xlsx hoặc .docx', 'bad');
    const images = files.filter((f) => f.type.startsWith('image/'));
    const box = $('#preview', main);
    box.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    try {
      const bytes = new Uint8Array(await docFile.arrayBuffer());
      const parsed = /\.xlsx$/i.test(docFile.name) ? await parseExerciseXlsx(bytes) : await parseExerciseDocx(bytes);
      renderImportPreview(box, parsed, { subs, images, fileName: docFile.name });
      box.scrollIntoView({ behavior: 'smooth' });
    } catch (e) {
      box.innerHTML = `<div class="alert bad" style="margin-top:14px">${esc(e.message)}</div>`;
    }
  };
  $('#pick', main).onclick = async () => {
    const files = await pickFile('.xlsx,.docx,image/*', true);
    if (files && files.length) handle(files);
  };
  const dz = $('#drop', main);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add('drag'); };
  dz.ondragleave = () => dz.classList.remove('drag');
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove('drag'); handle([...e.dataTransfer.files]); };
  $('#blank', main).onclick = () => editExerciseMeta(null, subs);
}

function metaForm(subs, meta = {}) {
  const known = subs.find((s) => s.id === meta.subject_id) || subs.find((s) => meta.subject_name && s.name.toLowerCase() === String(meta.subject_name).toLowerCase());
  const newName = !known && meta.subject_name ? meta.subject_name : '';
  return html(`<div class="form-grid">
    <label class="field"><span>Môn học</span><select class="input" name="subject">
      ${subs.map((s) => `<option value="${s.id}" ${known && known.id === s.id ? 'selected' : ''}>${esc(s.icon)} ${esc(s.name)}</option>`).join('')}
      ${newName ? `<option value="new" selected>＋ Môn mới: ${esc(newName)}</option>` : ''}</select></label>
    <label class="field" style="grid-column:span 2"><span>Tên bài tập</span><input class="input" name="title" maxlength="200" value="${esc(meta.title || '')}" placeholder="Ví dụ: Ôn tập chương 1"></label>
    <label class="field"><span>Bài học</span><input class="input" name="lesson" maxlength="200" value="${esc(meta.lesson || '')}" placeholder="Bài 5 – ..."></label>
    <label class="field"><span>Khối</span><select class="input" name="grade"><option value="">—</option>${[6, 7, 8, 9].map((g) => `<option ${Number(meta.grade) === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>
    <label class="field" style="grid-column:1/-1"><span>Mô tả / lời dặn (không bắt buộc)</span><input class="input" name="description" maxlength="2000" value="${esc(meta.description || '')}"></label>
  </div>`);
}
function readMeta(f, meta = {}) {
  const sv = f.querySelector('[name=subject]').value;
  const out = {
    title: f.querySelector('[name=title]').value.trim(),
    lesson: f.querySelector('[name=lesson]').value.trim(),
    grade: f.querySelector('[name=grade]').value || null,
    description: f.querySelector('[name=description]').value.trim(),
  };
  if (sv === 'new') out.subject_name = meta.subject_name;
  else out.subject_id = Number(sv);
  if (!out.title) throw new Error('Hãy nhập tên bài tập');
  return out;
}

function renderImportPreview(box, parsed, { subs, images, fileName }) {
  const imgByName = new Map(images.map((f) => [f.name.toLowerCase(), f]));
  const missing = [];
  for (const q of parsed.questions) {
    if (q.imageName) {
      const f = imgByName.get(q.imageName.toLowerCase());
      if (f) q._previewUrls = [URL.createObjectURL(f)];
      else missing.push(`${q.source}: chưa chọn ảnh "${q.imageName}"`);
    }
    if (q.images) q._previewUrls = q.images.map((im) => URL.createObjectURL(new Blob([im.data], { type: im.mime })));
  }
  const meta = parsed.meta || {};
  if (!meta.title) meta.title = fileName.replace(/\.(xlsx|docx)$/i, '');
  const form = metaForm(subs, meta);
  box.innerHTML = '';
  box.append(html(`<div class="card" style="margin-top:14px"><h2>Thông tin bài tập</h2><div id="meta"></div></div>`));
  $('#meta', box).append(form);
  const counts = {};
  parsed.questions.forEach((q) => (counts[q.type] = (counts[q.type] || 0) + 1));
  box.append(html(`<div class="card" style="margin-top:14px">
    <div class="row between"><h2 style="margin:0">Xem trước: ${parsed.questions.length} câu hỏi</h2>
      <div class="chips">${Object.entries(counts).map(([t, n]) => `${typeBadge(t).replace('</span>', ` ${n}</span>`)}`).join('')}</div></div>
    ${parsed.errors.length ? `<div class="alert bad" style="margin-top:12px"><b>⚠️ ${parsed.errors.length} câu bị lỗi, chưa đọc được:</b><ul>${parsed.errors.map((e) => `<li><b>${esc(e.where)}</b>: ${esc(e.message)}</li>`).join('')}</ul>
      <div class="small" style="margin-top:6px">Cô sửa trong file rồi chọn lại, hoặc lưu các câu đúng trước rồi thêm câu trên web.</div></div>` : ''}
    ${parsed.warnings.length || missing.length ? `<div class="alert" style="margin-top:12px"><ul>${[...missing, ...parsed.warnings].map((w) => `<li>${esc(w)}</li>`).join('')}</ul></div>` : ''}
    <p class="small muted">Thang điểm 10 chia đều: mỗi câu ${parsed.questions.length ? fmtNum(10 / parsed.questions.length) : 0} điểm. Ô màu xanh là đáp án đúng.</p>
    <div id="qs">${parsed.questions.map((q, i) => questionPreview(q, i + 1, /^Dòng/.test(q.source || '') ? `<span class="small muted">${esc(q.source)}</span>` : '')).join('')}</div>
    <div class="submit-bar row" style="justify-content:flex-end"><button class="btn" id="save" ${parsed.questions.length ? '' : 'disabled'}>💾 Lưu bài tập (${parsed.questions.length} câu)</button></div>
  </div>`));
  typeset(box);
  $('#save', box).onclick = async () => {
    let m;
    try {
      m = readMeta(form, meta);
    } catch (e) {
      return toast(e.message, 'bad');
    }
    if (parsed.errors.length && !(await confirmBox(`Có ${parsed.errors.length} câu lỗi sẽ không được lưu. Vẫn lưu ${parsed.questions.length} câu đúng?`, { ok: 'Vẫn lưu' }))) return;
    if (missing.length && !(await confirmBox(`Còn ${missing.length} ảnh chưa chọn. Các câu đó sẽ không có ảnh. Tiếp tục?`, { ok: 'Tiếp tục' }))) return;
    const btn = $('#save', box);
    btn.disabled = true;
    try {
      const questions = [];
      let n = 0;
      for (const q of parsed.questions) {
        n++;
        btn.textContent = `Đang lưu… (${n}/${parsed.questions.length})`;
        const out = { type: q.type, content: q.content, options: q.options, answer: q.answer, explanation: q.explanation, image_key: null };
        const blobs = [];
        if (q.imageName && imgByName.get(q.imageName.toLowerCase())) blobs.push(imgByName.get(q.imageName.toLowerCase()));
        if (q.images) for (const im of q.images) blobs.push(new Blob([im.data], { type: im.mime }));
        for (let i = 0; i < blobs.length; i++) {
          const key = await uploadImage(blobs[i]);
          if (i === 0) out.image_key = key;
          else out.content += `\n[[img:${key}]]`;
        }
        questions.push(out);
      }
      const r = await post('/api/teacher/exercises', { ...m, questions });
      toast(`Đã lưu bài tập (${r.question_count} câu)`, 'ok');
      go(`bai-tap/${r.id}`);
    } catch (e) {
      toast(e.message, 'bad');
      btn.disabled = false;
      btn.textContent = `💾 Lưu bài tập (${parsed.questions.length} câu)`;
    }
  };
}

async function editExerciseMeta(ex, subs) {
  const f = metaForm(subs, ex || {});
  const r = await modal({
    title: ex ? 'Sửa thông tin bài tập' : 'Bài tập mới (soạn trên web)', body: f,
    actions: [{ label: 'Hủy', cls: 'secondary' }, {
      label: ex ? 'Lưu' : 'Tạo bài tập',
      onClick: async () => {
        const m = readMeta(f, ex || {});
        if (ex) { await put(`/api/teacher/exercises/${ex.id}`, m); return ex.id; }
        return (await post('/api/teacher/exercises', { ...m, questions: [] })).id;
      },
    }],
  });
  if (r) {
    if (ex) location.reload();
    else go(`bai-tap/${r}`);
  }
}

// ================================================================ Chi tiết bài tập
async function exercise(main, { id }) {
  const [d, { subjects: subs }] = await Promise.all([get(`/api/teacher/exercises/${id}`), get('/api/teacher/subjects')]);
  const e = d.exercise;
  const qs = d.questions;
  main.innerHTML = `
    <a class="back" href="#/bai-tap">← Kho bài tập</a>
    <div class="small" style="color:${esc(e.color)};font-weight:700">${esc(e.icon)} ${esc(e.subject_name)}${e.grade ? ` · Khối ${e.grade}` : ''}</div>
    <div class="page-head"><div><h1>${esc(e.title)}</h1>${e.lesson ? `<div class="muted">${esc(e.lesson)}</div>` : ''}</div>
      <div class="row"><button class="btn" id="assign">📤 Giao bài</button><button class="btn secondary" id="meta">✏️ Sửa</button>
      <button class="btn secondary" id="copy">⧉ Nhân bản</button><button class="btn danger secondary" id="delete">🗑️</button></div></div>
    ${e.description ? `<div class="alert info" style="margin-bottom:14px">${esc(e.description)}</div>` : ''}
    <div class="card"><h3>Đã giao cho lớp</h3>
      ${d.assignments.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Lớp</th><th>Trạng thái</th><th class="hide-sm">Hạn nộp</th><th class="num">Đã nộp</th></tr></thead><tbody>
      ${d.assignments.map((a) => `<tr class="clickable" data-href="#/giao-bai/${a.id}"><td><b>${esc(a.class_name)}</b></td><td>${windowBadge(a.window)}</td>
        <td class="hide-sm small">${a.close_at ? fmtDate(a.close_at) : 'Không hạn'}</td><td class="num">${a.submitted}/${a.student_count}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="muted">Chưa giao cho lớp nào. Bấm <b>Giao bài</b> để bắt đầu.</div>'}</div>
    <div class="row between" style="margin:20px 0 10px"><h2 style="margin:0">${qs.length} câu hỏi <span class="muted small">· mỗi câu ${qs.length ? fmtNum(10 / qs.length) : 0} điểm</span></h2>
      <button class="btn secondary" id="addq">＋ Thêm câu hỏi</button></div>
    ${d.assignments.length ? '<div class="alert small" style="margin-bottom:10px">Bài đã giao: sửa câu hỏi sẽ áp dụng cho lượt làm mới, điểm bài đã nộp giữ nguyên.</div>' : ''}
    <div id="qs">${qs.length ? qs.map((q, i) => questionPreview(q, i + 1, `<span class="spacer"></span>
        <button class="icon-btn" data-up="${q.id}" title="Lên" ${i === 0 ? 'disabled' : ''}>↑</button>
        <button class="icon-btn" data-down="${q.id}" title="Xuống" ${i === qs.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="icon-btn" data-eq="${q.id}" title="Sửa">✏️</button>
        <button class="icon-btn" data-dq="${q.id}" title="${q.answered ? 'Đã có học sinh làm' : 'Xóa'}" ${q.answered ? 'disabled' : ''}>🗑️</button>`)).join('')
      : '<div class="card empty"><div class="big">📝</div><p>Chưa có câu hỏi.</p></div>'}</div>`;
  typeset(main);
  $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
  $('#assign', main).onclick = () => {
    if (!qs.length) return toast('Bài tập chưa có câu hỏi', 'bad');
    assignModal(e, d.assignments.map((a) => a.class_id));
  };
  $('#meta', main).onclick = () => editExerciseMeta(e, subs);
  $('#copy', main).onclick = async () => {
    const r = await post(`/api/teacher/exercises/${e.id}/copy`);
    toast('Đã tạo bản sao', 'ok');
    go(`bai-tap/${r.id}`);
  };
  $('#delete', main).onclick = async () => {
    if (!(await confirmBox(`Xóa bài tập "${e.title}"?`, { danger: true, ok: 'Xóa' }))) return;
    try { await del(`/api/teacher/exercises/${e.id}`); toast('Đã xóa', 'ok'); go('bai-tap'); } catch (err) { toast(err.message, 'bad'); }
  };
  const reload = () => exercise(main, { id });
  $('#addq', main).onclick = async () => { if (await questionEditor(null, e.id)) reload(); };
  $$('[data-eq]', main).forEach((b) => (b.onclick = async () => { if (await questionEditor(qs.find((q) => String(q.id) === b.dataset.eq), e.id)) reload(); }));
  $$('[data-dq]', main).forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('Xóa câu hỏi này?', { danger: true, ok: 'Xóa' }))) return;
    try { await del(`/api/teacher/questions/${b.dataset.dq}`); reload(); } catch (err) { toast(err.message, 'bad'); }
  }));
  const move = async (qid, dir) => {
    const ids = qs.map((q) => q.id);
    const i = ids.indexOf(Number(qid));
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await put(`/api/teacher/exercises/${e.id}/order`, { ids });
    reload();
  };
  $$('[data-up]', main).forEach((b) => (b.onclick = () => move(b.dataset.up, -1)));
  $$('[data-down]', main).forEach((b) => (b.onclick = () => move(b.dataset.down, 1)));
}

// Trình soạn câu hỏi
async function questionEditor(q, exerciseId) {
  const st = q
    ? JSON.parse(JSON.stringify({ type: q.type, content: q.content, options: q.options, answer: q.answer, explanation: q.explanation || '', image_key: q.image_key }))
    : { type: 'mcq', content: '', options: ['', '', '', ''], answer: 0, explanation: '', image_key: null };
  const el = html('<div></div>');
  const ensure = () => {
    if (st.type === 'mcq') {
      if (!Array.isArray(st.options) || st.options.length < 2) st.options = ['', '', '', ''];
      if (!Number.isInteger(st.answer)) st.answer = 0;
    } else if (st.type === 'true_false') {
      if (!Array.isArray(st.options) || st.options.length !== 4) st.options = ['', '', '', ''];
      if (!Array.isArray(st.answer) || st.answer.length !== 4) st.answer = [true, true, true, true];
    } else if (st.type === 'short') {
      if (!st.answer || !Array.isArray(st.answer.accepted)) st.answer = { accepted: [''], tolerance: 0 };
    } else if (!st.answer || typeof st.answer.guide !== 'string') st.answer = { guide: '' };
  };
  const draw = () => {
    ensure();
    let part = '';
    if (st.type === 'mcq') {
      part = `<div style="font-weight:600;margin:12px 0 6px">Phương án (chọn ô tròn ở đáp án đúng)</div>
        ${st.options.map((o, i) => `<div class="row" style="margin-bottom:8px;flex-wrap:nowrap"><label class="check" style="flex:none"><input type="radio" name="ans" value="${i}" ${st.answer === i ? 'checked' : ''}><b>${LETTERS[i]}</b></label>
          <input class="input" data-opt="${i}" value="${esc(o)}" placeholder="Phương án ${LETTERS[i]}">
          ${st.options.length > 2 ? `<button type="button" class="icon-btn" data-rm="${i}">✕</button>` : ''}</div>`).join('')}
        ${st.options.length < 6 ? '<button type="button" class="btn small ghost" id="addopt">＋ Thêm phương án</button>' : ''}`;
    } else if (st.type === 'true_false') {
      part = `<div style="font-weight:600;margin:12px 0 6px">4 ý và đáp án Đúng/Sai</div>
        ${st.options.map((o, i) => `<div class="row" style="margin-bottom:8px;flex-wrap:nowrap"><b style="width:22px">${'abcd'[i]})</b>
          <input class="input" data-opt="${i}" value="${esc(o)}">
          <select class="input" data-tfa="${i}" style="width:100px;flex:none"><option value="1" ${st.answer[i] ? 'selected' : ''}>Đúng</option><option value="0" ${st.answer[i] ? '' : 'selected'}>Sai</option></select></div>`).join('')}`;
    } else if (st.type === 'short') {
      part = `<div class="form-grid" style="margin-top:12px">
        <label class="field" style="grid-column:1/-1"><span>Đáp án chấp nhận (mỗi dòng một đáp án)</span><textarea class="input" id="acc" rows="3">${esc(st.answer.accepted.join('\n'))}</textarea></label>
        <label class="field"><span>Sai số cho phép (nếu là số)</span><input class="input" id="tol" inputmode="decimal" value="${esc(String(st.answer.tolerance || 0).replace('.', ','))}"></label></div>
        <div class="small muted">Không phân biệt chữ hoa/thường; số viết 3,5 hay 3.5 đều được.</div>`;
    } else {
      part = `<label class="field" style="margin-top:12px"><span>Gợi ý chấm (học sinh không thấy)</span><textarea class="input" id="guide" rows="3">${esc(st.answer.guide)}</textarea></label>`;
    }
    el.innerHTML = `
      <div class="form-grid"><label class="field"><span>Loại câu</span><select class="input" id="type">${Object.entries(TYPE_LABELS).map(([k, v]) => `<option value="${k}" ${st.type === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label></div>
      <label class="field" style="margin-top:12px"><span>Nội dung câu hỏi <span class="muted small">(công thức: $x^2$, hóa: $\\ce{H2O}$)</span></span><textarea class="input" id="content" rows="4">${esc(st.content)}</textarea></label>
      <div class="row" style="margin-top:8px">${st.image_key ? `<img class="qimg" src="/media/${esc(st.image_key)}" style="max-height:120px;margin:0"><button type="button" class="btn small danger secondary" id="rmimg">Bỏ ảnh</button>` : ''}
        <button type="button" class="btn small secondary" id="addimg">🖼️ ${st.image_key ? 'Đổi ảnh' : 'Thêm ảnh / bản đồ'}</button></div>
      ${part}
      <label class="field" style="margin-top:12px"><span>Giải thích (học sinh xem sau khi nộp)</span><textarea class="input" id="exp" rows="2">${esc(st.explanation || '')}</textarea></label>
      <div style="font-weight:600;margin:14px 0 6px">Xem trước</div><div id="pv"></div>`;
    preview();
  };
  const collect = () => {
    st.content = $('#content', el).value;
    st.explanation = $('#exp', el).value;
    if (st.type === 'mcq' || st.type === 'true_false') {
      $$('[data-opt]', el).forEach((i) => (st.options[Number(i.dataset.opt)] = i.value));
    }
    if (st.type === 'mcq') {
      const r = el.querySelector('[name=ans]:checked');
      st.answer = r ? Number(r.value) : 0;
    }
    if (st.type === 'true_false') $$('[data-tfa]', el).forEach((s) => (st.answer[Number(s.dataset.tfa)] = s.value === '1'));
    if (st.type === 'short') st.answer = { accepted: $('#acc', el).value.split('\n').map((x) => x.trim()).filter(Boolean), tolerance: $('#tol', el).value };
    if (st.type === 'essay') st.answer = { guide: $('#guide', el).value };
  };
  const preview = () => {
    const pv = $('#pv', el);
    try {
      const n = normalizeQuestion(st);
      pv.innerHTML = questionPreview(n, q ? q.position : '…');
    } catch (e) {
      pv.innerHTML = `<div class="alert small">${esc(e.message)}</div>`;
    }
    typeset(pv);
  };
  el.addEventListener('input', () => { collect(); preview(); });
  el.addEventListener('change', (ev) => {
    if (ev.target.id === 'type') {
      collect();
      st.type = ev.target.value;
      st.options = null;
      st.answer = null;
      draw();
    } else { collect(); preview(); }
  });
  el.addEventListener('click', async (ev) => {
    if (ev.target.id === 'addopt') { collect(); st.options.push(''); draw(); }
    const rm = ev.target.closest('[data-rm]');
    if (rm) {
      collect();
      const i = Number(rm.dataset.rm);
      st.options.splice(i, 1);
      if (st.answer >= st.options.length) st.answer = 0;
      else if (st.answer > i) st.answer--;
      draw();
    }
    if (ev.target.id === 'rmimg') { collect(); st.image_key = null; draw(); }
    if (ev.target.id === 'addimg') {
      const f = await pickFile('image/*');
      if (!f) return;
      ev.target.disabled = true;
      ev.target.textContent = 'Đang tải ảnh…';
      try { collect(); st.image_key = await uploadImage(f); draw(); } catch (e) { toast(e.message, 'bad'); draw(); }
    }
  });
  draw();
  return modal({
    title: q ? 'Sửa câu hỏi' : 'Thêm câu hỏi', body: el, wide: true,
    actions: [{ label: 'Hủy', cls: 'secondary' }, {
      label: 'Lưu câu hỏi',
      onClick: async () => {
        collect();
        const n = normalizeQuestion(st);
        if (q) await put(`/api/teacher/questions/${q.id}`, n);
        else await post(`/api/teacher/exercises/${exerciseId}/questions`, n);
        toast('Đã lưu câu hỏi', 'ok');
        return true;
      },
    }],
  });
}

// ================================================================ Giao bài
function settingsForm(a = {}) {
  return `<div class="form-grid">
    <label class="field"><span>Mở bài lúc <span class="muted small">(để trống = mở ngay)</span></span><input class="input" type="datetime-local" name="open_at" value="${toLocalInput(a.open_at)}"></label>
    <label class="field"><span>Hạn nộp <span class="muted small">(để trống = không hạn)</span></span><input class="input" type="datetime-local" name="close_at" value="${toLocalInput(a.close_at)}"></label>
    <label class="field"><span>Số lần được làm <span class="muted small">(0 = không giới hạn)</span></span><input class="input" type="number" min="0" max="100" name="max_attempts" value="${a.max_attempts ?? 1}"></label>
    <label class="field"><span>Điểm được tính</span><select class="input" name="score_policy"><option value="highest" ${a.score_policy !== 'latest' ? 'selected' : ''}>Lần cao nhất</option><option value="latest" ${a.score_policy === 'latest' ? 'selected' : ''}>Lần làm cuối cùng</option></select></label>
  </div>
  <label class="check"><input type="checkbox" name="shuffle_questions" ${a.shuffle_questions === 0 ? '' : 'checked'}> Trộn thứ tự câu hỏi</label>
  <label class="check"><input type="checkbox" name="shuffle_options" ${a.shuffle_options === 0 ? '' : 'checked'}> Trộn thứ tự phương án A, B, C, D</label>`;
}
function readSettings(el) {
  const v = (n) => el.querySelector(`[name=${n}]`);
  const s = {
    open_at: fromLocalInput(v('open_at').value),
    close_at: fromLocalInput(v('close_at').value),
    max_attempts: Number(v('max_attempts').value || 0),
    score_policy: v('score_policy').value,
    shuffle_questions: v('shuffle_questions').checked,
    shuffle_options: v('shuffle_options').checked,
  };
  if (s.open_at && s.close_at && s.close_at <= s.open_at) throw new Error('Hạn nộp phải sau giờ mở bài');
  if (s.close_at && s.close_at < Date.now() && !confirm('Hạn nộp đã qua, học sinh sẽ không làm được. Vẫn lưu?')) throw new Error('Đã hủy');
  return s;
}

async function assignModal(ex, already = []) {
  const { classes: list } = await get('/api/teacher/classes');
  if (!list.length) return toast('Chưa có lớp nào. Hãy tải danh sách lớp trước.', 'bad');
  const grades = [...new Set(list.map((c) => c.grade || 0))].sort();
  const el = html(`<div>
    <p class="muted" style="margin-top:0">Bài: <b>${esc(ex.title)}</b></p>
    <div style="font-weight:600;margin-bottom:6px">Chọn lớp</div>
    ${grades.map((g) => `<div style="margin-bottom:8px"><div class="small muted">${g ? 'Khối ' + g : 'Khác'} <button type="button" class="btn ghost small" data-all="${g}">Chọn cả khối</button></div>
      <div class="chips">${list.filter((c) => (c.grade || 0) === g).map((c) => `<label class="chip" style="cursor:${already.includes(c.id) ? 'not-allowed' : 'pointer'};opacity:${already.includes(c.id) ? 0.5 : 1}">
        <input type="checkbox" value="${c.id}" data-g="${g}" ${already.includes(c.id) ? 'disabled' : ''} ${!already.includes(c.id) && ex.grade && c.grade === ex.grade ? 'checked' : ''}> ${esc(c.name)}${already.includes(c.id) ? ' (đã giao)' : ''}</label>`).join('')}</div></div>`).join('')}
    <div style="margin-top:12px">${settingsForm({})}</div></div>`);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-all]');
    if (b) $$(`input[data-g="${b.dataset.all}"]:not(:disabled)`, el).forEach((i) => (i.checked = true));
  });
  const r = await modal({
    title: '📤 Giao bài cho lớp', body: el,
    actions: [{ label: 'Hủy', cls: 'secondary' }, {
      label: 'Giao bài',
      onClick: async () => {
        const class_ids = $$('input[type=checkbox][data-g]:checked', el).map((i) => Number(i.value));
        if (!class_ids.length) throw new Error('Hãy chọn ít nhất một lớp');
        return post('/api/teacher/assignments', { exercise_id: ex.id, class_ids, ...readSettings(el) });
      },
    }],
  });
  if (r) {
    toast(`Đã giao cho ${r.created.length} lớp`, 'ok');
    location.reload();
  }
}

let asFilter = { cls: '', win: '' };
async function assignments(main) {
  const [{ assignments: list }, { classes: cls }] = await Promise.all([get('/api/teacher/assignments'), get('/api/teacher/classes')]);
  main.innerHTML = `
    <div class="page-head"><h1>📤 Giao bài & bảng điểm</h1><a class="btn secondary" href="#/bai-tap">Chọn bài tập để giao</a></div>
    <div class="row" style="margin-bottom:14px">
      <select class="input" id="cls" style="max-width:180px"><option value="">Tất cả lớp</option>${cls.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <div class="chips">${[['', 'Tất cả'], ['open', 'Đang mở'], ['upcoming', 'Chưa mở'], ['closed', 'Đã đóng']].map(([k, v]) => `<button class="chip" data-w="${k}">${v}</button>`).join('')}</div></div>
    <div id="list"></div>`;
  $('#cls', main).value = asFilter.cls;
  const draw = () => {
    $$('[data-w]', main).forEach((b) => b.classList.toggle('active', b.dataset.w === asFilter.win));
    const items = list.filter((a) => (!asFilter.cls || String(a.class_id) === asFilter.cls) && (!asFilter.win || a.window === asFilter.win));
    $('#list', main).innerHTML = items.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Bài tập</th><th>Lớp</th><th class="hide-sm">Thời gian</th><th>Đã nộp</th><th></th></tr></thead><tbody>
      ${items.map((a) => `<tr class="clickable" data-href="#/giao-bai/${a.id}">
        <td><span style="color:${esc(a.color)}">${esc(a.icon)}</span> <b>${esc(a.title)}</b><div class="small muted">${esc(a.subject_name)}${a.lesson ? ' · ' + esc(a.lesson) : ''}</div></td>
        <td><b>${esc(a.class_name)}</b></td>
        <td class="hide-sm small">${a.open_at ? 'Mở ' + fmtShort(a.open_at) + '<br>' : ''}${a.close_at ? 'Hạn ' + fmtShort(a.close_at) : 'Không hạn'}</td>
        <td style="min-width:110px"><div class="small"><b>${a.submitted}</b>/${a.student_count}</div><div class="bar"><div style="width:${a.student_count ? (a.submitted / a.student_count) * 100 : 0}%;background:var(--primary)"></div></div></td>
        <td class="nowrap">${windowBadge(a.window)} ${a.pending_essays ? `<span class="badge warn">✍️ ${a.pending_essays}</span>` : ''}</td></tr>`).join('')}
      </tbody></table></div>` : `<div class="card empty"><div class="big">📭</div><p>Chưa có bài nào được giao.</p><a class="btn" href="#/bai-tap">Mở kho bài tập</a></div>`;
    $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
  };
  $('#cls', main).onchange = (e) => ((asFilter.cls = e.target.value), draw());
  $$('[data-w]', main).forEach((b) => (b.onclick = () => ((asFilter.win = b.dataset.w), draw())));
  draw();
}

async function assignment(main, { id }, query) {
  const gb = await get(`/api/teacher/assignments/${id}/gradebook`);
  const a = gb.assignment;
  let tab = query.get('tab') || 'diem';
  main.innerHTML = `
    <a class="back" href="#/giao-bai">← Danh sách giao bài</a>
    <div class="small" style="color:${esc(a.color)};font-weight:700">${esc(a.icon)} ${esc(a.subject_name)}</div>
    <div class="page-head"><div><h1>${esc(a.title)} · Lớp ${esc(a.class_name)}</h1>
      <div class="muted small">${windowBadge(a.window)} ${a.open_at ? 'Mở ' + fmtDate(a.open_at) + ' · ' : ''}${a.close_at ? 'Hạn ' + fmtDate(a.close_at) : 'Không hạn nộp'} · ${a.max_attempts ? a.max_attempts + ' lượt' : 'Không giới hạn lượt'} · Tính điểm ${a.score_policy === 'latest' ? 'lần cuối' : 'lần cao nhất'}</div></div>
      <a class="btn secondary small" href="#/bai-tap/${a.exercise_id}">Xem đề</a></div>
    <div class="tabs"><button data-tab="diem">📋 Bảng điểm</button><button data-tab="phan-tich">📊 Phân tích câu hỏi</button><button data-tab="cai-dat">⚙️ Cài đặt</button></div>
    <div id="tab"></div>`;
  const box = $('#tab', main);
  const show = async (t) => {
    tab = t;
    history.replaceState(null, '', `#/giao-bai/${id}?tab=${t}`);
    $$('[data-tab]', main).forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    box.innerHTML = '<div class="loading"><div class="spinner"></div></div>';
    if (t === 'diem') gradebookTab(box, gb);
    else if (t === 'phan-tich') analysisTab(box, await get(`/api/teacher/assignments/${id}/analysis`));
    else settingsTab(box, a);
  };
  $$('[data-tab]', main).forEach((b) => (b.onclick = () => show(b.dataset.tab)));
  show(tab);
}

function statusOf(r) {
  if (r.score === null) return r.in_progress ? '<span class="badge warn">Đang làm</span>' : '<span class="badge gray">Chưa làm</span>';
  if (r.score_status === 'pending_essay') return '<span class="badge warn">Chờ chấm TL</span>';
  return '<span class="badge ok">Đã nộp</span>';
}

function gradebookTab(box, gb) {
  const a = gb.assignment;
  let onlyMissing = false;
  const draw = () => {
    const rows = onlyMissing ? gb.rows.filter((r) => r.score === null) : gb.rows;
    const notDone = gb.rows.filter((r) => r.score === null).length;
    box.innerHTML = `
      <div class="grid stats">
        <div class="stat c1"><div class="v">${gb.summary.submitted}/${gb.summary.total}</div><div class="l">Đã nộp</div></div>
        <div class="stat c3"><div class="v">${fmtScore(gb.summary.average)}</div><div class="l">Điểm trung bình</div></div>
        <div class="stat c4"><div class="v">${notDone}</div><div class="l">Chưa làm</div></div>
      </div>
      <div class="row between" style="margin:14px 0 10px"><label class="check"><input type="checkbox" id="miss" ${onlyMissing ? 'checked' : ''}> Chỉ hiện học sinh chưa làm</label>
        <button class="btn secondary" id="export">⬇ Xuất Excel</button></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>Họ và tên</th><th class="num">Điểm</th><th class="num hide-sm">Số lần</th><th class="hide-sm">Nộp lúc</th><th>Trạng thái</th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr class="${r.attempt_id ? 'clickable' : ''}" ${r.attempt_id ? `data-href="#/bai-lam/${r.attempt_id}"` : ''}>
        <td class="muted">${i + 1}</td><td><b>${esc(r.full_name)}</b></td>
        <td class="num"><span class="badge ${scoreClass(r.score)}">${fmtScore(r.score)}</span></td>
        <td class="num hide-sm">${r.attempts}</td><td class="hide-sm small">${r.submitted_at ? fmtShort(r.submitted_at) : ''}</td><td>${statusOf(r)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">Không có học sinh</td></tr>'}
      </tbody></table></div>`;
    $('#miss', box).onchange = (e) => ((onlyMissing = e.target.checked), draw());
    $$('[data-href]', box).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
    $('#export', box).onclick = () => {
      const maxN = Math.max(0, ...gb.rows.map((r) => r.all_attempts.length));
      const head = ['STT', 'Họ và tên', 'Gmail', 'Điểm', 'Trạng thái', 'Số lần làm', ...Array.from({ length: maxN }, (_, i) => `Lần ${i + 1}`), 'Nộp lúc'];
      const data = gb.rows.map((r, i) => [
        i + 1, r.full_name, r.email, r.score ?? '',
        r.score === null ? (r.in_progress ? 'Đang làm' : 'Chưa làm') : r.score_status === 'pending_essay' ? 'Chờ chấm tự luận' : 'Đã nộp',
        r.attempts, ...Array.from({ length: maxN }, (_, k) => r.all_attempts[k]?.total_score ?? ''), r.submitted_at ? fmtDate(r.submitted_at) : '',
      ]);
      const info = [['Thông tin', ''], ['Bài tập', a.title], ['Môn', a.subject_name], ['Lớp', a.class_name], ['Hạn nộp', a.close_at ? fmtDate(a.close_at) : 'Không hạn'],
        ['Đã nộp', `${gb.summary.submitted}/${gb.summary.total}`], ['Điểm trung bình', gb.summary.average ?? ''], ['Xuất lúc', fmtDate(Date.now())]];
      const bytes = writeXlsx([
        { name: `Lop ${a.class_name}`, rows: [head, ...data], widths: [6, 28, 30, 8, 16, 10, ...Array(maxN).fill(8), 18] },
        { name: 'Thong tin', rows: info, widths: [18, 50] },
      ]);
      download(bytes, `Bang-diem_${safeFileName(a.title)}_Lop-${safeFileName(a.class_name)}.xlsx`, XLSX_MIME);
    };
  };
  draw();
}

function analysisTab(box, data) {
  const qs = data.questions.slice();
  const answered = qs.filter((q) => q.rate !== null);
  if (!answered.length) {
    box.innerHTML = '<div class="card empty"><div class="big">📊</div><p>Chưa có học sinh nộp bài.</p></div>';
    return;
  }
  qs.sort((x, y) => (x.rate ?? 101) - (y.rate ?? 101));
  const color = (r) => (r >= 80 ? 'var(--ok)' : r >= 50 ? 'var(--warn)' : 'var(--bad)');
  box.innerHTML = `<p class="muted">Sắp xếp từ câu <b>làm sai nhiều nhất</b>. Tỉ lệ đúng tính theo điểm đạt được trên điểm tối đa của câu.</p>
    <div class="stack">${qs.map((q) => {
      let detail = '';
      if (q.type === 'mcq') {
        const total = q.distribution.reduce((s, v) => s + v, 0) + q.blank;
        detail = `<div class="dist">${q.options.map((o, i) => `<div class="dist-row ${i === q.answer ? 'is-correct' : ''}"><span class="L">${LETTERS[i]}${i === q.answer ? '✓' : ''}</span>
          <div class="bar"><div style="width:${total ? (q.distribution[i] / total) * 100 : 0}%;background:${i === q.answer ? 'var(--ok)' : '#a5b4fc'}"></div></div><span class="small">${q.distribution[i]} HS</span></div>`).join('')}
          ${q.blank ? `<div class="small muted">Bỏ trống: ${q.blank}</div>` : ''}</div>`;
      } else if (q.type === 'true_false') {
        detail = `<div class="dist">${q.options.map((o, i) => `<div class="dist-row"><span class="L">${'abcd'[i]}</span><div class="bar"><div style="width:${q.statement_rates[i] ?? 0}%;background:${color(q.statement_rates[i] ?? 0)}"></div></div><span class="small">${fmtNum(q.statement_rates[i] ?? 0, 0)}%</span></div>`).join('')}</div>`;
      } else if (q.type === 'short') {
        detail = `<div class="small" style="margin-top:8px"><b>Câu trả lời hay gặp:</b> ${q.top_answers.map(([k, n]) => `<span class="badge gray">${esc(k)} × ${n}</span>`).join(' ')}</div>`;
      }
      return `<div class="card"><div class="qhead"><span class="qnum">Câu ${q.number}</span>${typeBadge(q.type)}<span class="spacer"></span>
        <b style="color:${q.rate === null ? 'var(--muted)' : color(q.rate)}">${q.rate === null ? 'Chưa chấm' : fmtNum(q.rate, 0) + '% đúng'}</b></div>
        <div class="qcontent small">${rich(q.content)}</div>
        ${q.rate !== null ? `<div class="bar" style="margin-top:8px"><div style="width:${q.rate}%;background:${color(q.rate)}"></div></div>` : ''}
        ${detail}</div>`;
    }).join('')}</div>`;
  typeset(box);
}

function settingsTab(box, a) {
  box.innerHTML = `<div class="card"><h3>Cài đặt lượt giao bài</h3><div id="form">${settingsForm(a)}</div>
    <div class="row" style="justify-content:space-between;margin-top:16px"><button class="btn danger secondary" id="del">🗑️ Thu hồi bài (xóa cả bài làm)</button><button class="btn" id="save">Lưu cài đặt</button></div></div>`;
  $('#save', box).onclick = async () => {
    try {
      await put(`/api/teacher/assignments/${a.id}`, readSettings($('#form', box)));
      toast('Đã lưu', 'ok');
      location.reload();
    } catch (e) {
      if (e.message !== 'Đã hủy') toast(e.message, 'bad');
    }
  };
  $('#del', box).onclick = async () => {
    if (!(await confirmBox(`Thu hồi bài "${a.title}" của lớp ${a.class_name}? TOÀN BỘ bài làm và điểm của lớp cho bài này sẽ bị xóa, không khôi phục được.`, { danger: true, ok: 'Xóa vĩnh viễn' }))) return;
    await del(`/api/teacher/assignments/${a.id}`);
    toast('Đã thu hồi', 'ok');
    go('giao-bai');
  };
}

// ================================================================ Chấm tự luận
async function essays(main) {
  const { attempts } = await get('/api/teacher/essays/pending');
  updatePendingBadge(attempts.length);
  main.innerHTML = `<div class="page-head"><h1>✍️ Chấm tự luận</h1></div>
    ${attempts.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Học sinh</th><th>Bài</th><th class="hide-sm">Nộp lúc</th><th class="num">Điểm tự chấm</th></tr></thead><tbody>
    ${attempts.map((a) => `<tr class="clickable" data-href="#/bai-lam/${a.id}?from=cham"><td><b>${esc(a.full_name)}</b><div class="small muted">Lớp ${esc(a.class_name)}</div></td>
      <td><span style="color:${esc(a.color)}">${esc(a.icon)}</span> ${esc(a.title)}</td><td class="hide-sm small">${fmtShort(a.submitted_at)}</td><td class="num">${fmtScore(a.auto_score)}</td></tr>`).join('')}
    </tbody></table></div>` : '<div class="card empty"><div class="big">🎉</div><p>Không còn bài tự luận nào chờ chấm.</p></div>'}`;
  $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
}

async function attemptView(main, { id }, query) {
  const d = await get(`/api/teacher/attempts/${id}`);
  const fromCham = query.get('from') === 'cham';
  const a = d.assignment;
  const submitted = d.status !== 'in_progress';
  main.innerHTML = `
    <a class="back" href="${fromCham ? '#/cham-bai' : `#/giao-bai/${a.id}`}">← ${fromCham ? 'Danh sách chờ chấm' : 'Bảng điểm lớp ' + esc(a.class_name)}</a>
    <div class="page-head"><div><h1>${esc(d.student.full_name)}</h1>
      <div class="muted small">Lớp ${esc(a.class_name)} · ${esc(a.subject.icon)} ${esc(a.title)} · Lần ${d.attempt_no}${d.submitted_at ? ' · Nộp ' + fmtDate(d.submitted_at) : ' · Đang làm'}</div></div>
      <a class="btn secondary small" href="#/hoc-sinh/${d.student.id}">Hồ sơ học sinh</a></div>
    ${submitted ? resultHero(d, { forTeacher: true }) : '<div class="alert">Học sinh đang làm bài — dưới đây là bản nháp đã lưu.</div>'}
    <div class="card" style="margin-top:14px"><div class="qnav">${d.questions.map((q) => `<button type="button" class="${submitted ? navClass(q) : ''}" data-go="${q.id}">${q.number}</button>`).join('')}</div></div>
    <div class="stack" style="margin-top:14px">${d.questions.map((q) => resultCard(q, { grading: submitted })).join('')}</div>
    ${submitted ? '<div class="submit-bar"><button class="btn block ok" id="save">💾 Lưu điểm & nhận xét</button></div>' : ''}`;
  typeset(main);
  $$('[data-go]', main).forEach((b) => (b.onclick = () => document.getElementById(`q-${b.dataset.go}`).scrollIntoView({ behavior: 'smooth' })));
  const save = $('#save', main);
  if (!save) return;
  save.onclick = async () => {
    const grades = {};
    for (const q of d.questions) {
      const g = {};
      const p = main.querySelector(`[data-points="${q.id}"]`);
      if (p) g.points = p.value.trim();
      const c = main.querySelector(`[data-comment="${q.id}"]`);
      if (c) g.comment = c.value;
      grades[q.id] = g;
    }
    save.disabled = true;
    try {
      const r = await put(`/api/teacher/attempts/${id}/essay`, { grades });
      toast(r.status === 'graded' ? `Đã chấm xong: ${fmtScore(r.total_score)} điểm` : 'Đã lưu (còn câu tự luận chưa có điểm)', 'ok');
      const pend = await get('/api/teacher/essays/pending');
      updatePendingBadge(pend.attempts.length);
      if (fromCham && r.status === 'graded' && pend.attempts.length) location.hash = `#/bai-lam/${pend.attempts[0].id}?from=cham`;
      else attemptView(main, { id }, query);
    } catch (e) {
      toast(e.message, 'bad');
      save.disabled = false;
    }
  };
}

// ================================================================ Hồ sơ học sinh
async function studentHistory(main, { id }) {
  const { student: s, attempts } = await get(`/api/teacher/students/${id}/history`);
  const done = attempts.filter((a) => a.status === 'graded');
  const avg = done.length ? done.reduce((x, a) => x + a.total_score, 0) / done.length : null;
  const points = done.map((a) => ({ v: a.total_score, label: a.title, short: new Date(a.submitted_at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) }));
  main.innerHTML = `
    <a class="back" href="#/lop?c=${s.class_id}">← Lớp ${esc(s.class_name)}</a>
    <div class="page-head"><div><h1>${esc(s.full_name)}</h1><div class="muted small">Lớp ${esc(s.class_name)} · ${esc(s.email)}${s.active ? '' : ' · <span class="badge gray">Đã khóa</span>'}</div></div></div>
    <div class="grid stats">
      <div class="stat c1"><div class="v">${attempts.filter((a) => a.status !== 'in_progress').length}</div><div class="l">Lần nộp bài</div></div>
      <div class="stat c3"><div class="v">${fmtScore(avg)}</div><div class="l">Điểm trung bình</div></div>
      <div class="stat c2"><div class="v">${s.last_login_at ? relTime(s.last_login_at) : 'Chưa'}</div><div class="l">Đăng nhập gần nhất</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h3>Điểm theo thời gian</h3>${scoreChart(points)}</div>
    <div class="card" style="margin-top:14px"><h3>Lịch sử làm bài</h3>
      ${attempts.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Bài</th><th class="hide-sm">Thời gian</th><th class="num">Điểm</th></tr></thead><tbody>
      ${attempts.slice().reverse().map((a) => `<tr class="clickable" data-href="#/bai-lam/${a.id}"><td><span style="color:${esc(a.color)}">${esc(a.icon)}</span> <b>${esc(a.title)}</b><div class="small muted">${esc(a.subject_name)} · lần ${a.attempt_no}</div></td>
        <td class="hide-sm small">${a.submitted_at ? fmtDate(a.submitted_at) : 'Đang làm (bắt đầu ' + fmtShort(a.started_at) + ')'}</td>
        <td class="num"><span class="badge ${a.status === 'pending_essay' ? 'warn' : a.status === 'in_progress' ? 'gray' : scoreClass(a.total_score)}">${a.status === 'in_progress' ? '…' : fmtScore(a.total_score)}</span></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="empty small">Chưa làm bài nào.</div>'}</div>`;
  $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
}

export const teacherViews = {
  dashboard, subjects, classes, exercises, importExercise, exercise, assignments, assignment, essays, attemptView, studentHistory,
};
