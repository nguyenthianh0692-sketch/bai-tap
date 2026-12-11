// Giao diện học sinh
import { esc, rich, img, typeset, toast, fmtScore, fmtShort, fmtDate, relTime, confirmBox, debounce, scoreClass, scoreChart, $, $$ } from './ui.js';
import { get, post, put } from './api.js';
import { LETTERS } from '../lib/questions.js';
import { resultCard, resultHero, navClass, typeBadge } from './qview.js';
import { state } from './app.js';

// ------------------------------------------------------------ Trang chủ
let subjectFilter = 'all';

function taskCard(a) {
  const c = a.subject.color;
  const meta = [`📝 ${a.question_count} câu`];
  if (a.close_at) meta.push(`⏰ Hạn: ${fmtShort(a.close_at)}${a.window === 'open' ? ` (${relTime(a.close_at)})` : ''}`);
  if (a.window === 'upcoming') meta.push(`🔓 Mở lúc ${fmtShort(a.open_at)}`);
  if (a.max_attempts > 0) meta.push(`🔁 Còn ${a.attempts_left}/${a.max_attempts} lượt`);
  else meta.push('🔁 Không giới hạn lượt');
  let score = '';
  if (a.score !== null) {
    score = a.score_status === 'pending_essay'
      ? `<span class="badge warn">⏳ ${fmtScore(a.score)} + tự luận</span>`
      : `<span class="score-pill">⭐ ${fmtScore(a.score)}/10</span>`;
  }
  let btns = '';
  const canStart = a.window === 'open' && (a.attempts_left === null || a.attempts_left > 0);
  if (a.in_progress_attempt_id) btns = `<a class="btn small" href="#/lam/${a.in_progress_attempt_id}">▶ Làm tiếp</a>`;
  else if (a.attempts_used === 0 && canStart) btns = `<button class="btn small" data-start="${a.id}">Bắt đầu làm</button>`;
  else {
    if (a.last_attempt_id) btns += `<a class="btn small secondary" href="#/lam/${a.last_attempt_id}">Xem kết quả</a>`;
    if (a.attempts_used > 0 && canStart) btns += `<button class="btn small" data-start="${a.id}">Làm lại</button>`;
    if (a.window === 'upcoming') btns += `<span class="badge gray">Chưa mở</span>`;
    if (a.window === 'closed' && a.attempts_used === 0) btns += `<span class="badge bad">Đã hết hạn</span>`;
  }
  return `<div class="task" style="--c:${esc(c)}"><div class="stripe"></div><div class="body">
    <span class="subj">${esc(a.subject.icon)} ${esc(a.subject.name)}${a.lesson ? ` · <span class="muted" style="font-weight:500">${esc(a.lesson)}</span>` : ''}</span>
    <div class="title">${esc(a.title)}</div>
    <div class="meta">${meta.map((m) => `<span>${esc(m)}</span>`).join('')}</div>
    <div class="actions"><div>${score}</div><div class="row">${btns}</div></div></div></div>`;
}

async function home(main) {
  const { assignments } = await get('/api/student/assignments');
  const me = state.me;
  const subjects = [];
  for (const a of assignments) if (!subjects.some((s) => s.id === a.subject.id)) subjects.push(a.subject);
  subjects.sort((x, y) => x.sort_order - y.sort_order || x.name.localeCompare(y.name, 'vi'));
  if (!subjects.some((s) => String(s.id) === String(subjectFilter))) subjectFilter = 'all';

  const draw = () => {
    const list = assignments.filter((a) => subjectFilter === 'all' || String(a.subject.id) === String(subjectFilter));
    const groups = [
      ['🔥 Đang làm dở', list.filter((a) => a.in_progress_attempt_id)],
      ['📝 Cần làm', list.filter((a) => !a.in_progress_attempt_id && a.window === 'open' && a.attempts_used === 0)],
      ['🗓️ Sắp mở', list.filter((a) => a.window === 'upcoming')],
      ['✅ Đã nộp', list.filter((a) => !a.in_progress_attempt_id && a.attempts_used > 0)],
      ['⌛ Đã hết hạn', list.filter((a) => a.window === 'closed' && a.attempts_used === 0 && !a.in_progress_attempt_id)],
    ];
    const todo = assignments.filter((a) => !a.in_progress_attempt_id && a.window === 'open' && a.attempts_used === 0).length;
    main.innerHTML = `
      <div class="hello"><h1>Chào ${esc(me.student.full_name.split(' ').pop())}! 👋</h1>
        <div>Lớp ${esc(me.student.class_name)} · ${todo ? `Em có <b>${todo}</b> bài cần làm` : 'Em đã làm hết bài được giao 🎉'}</div></div>
      ${subjects.length > 1 ? `<div class="chips" style="margin-top:16px">
        <button class="chip ${subjectFilter === 'all' ? 'active' : ''}" data-f="all">Tất cả</button>
        ${subjects.map((s) => `<button class="chip ${String(subjectFilter) === String(s.id) ? 'active' : ''}" style="--c:${esc(s.color)}" data-f="${s.id}">${esc(s.icon)} ${esc(s.name)}</button>`).join('')}
      </div>` : ''}
      ${groups
        .filter(([, l]) => l.length)
        .map(([t, l]) => `<div class="section-title">${t} <span class="count">${l.length}</span></div><div class="grid cols-2">${l.map(taskCard).join('')}</div>`)
        .join('') || `<div class="card empty" style="margin-top:16px"><div class="big">🌤️</div><p>Chưa có bài tập nào được giao.</p></div>`}`;
    $$('[data-f]', main).forEach((b) => (b.onclick = () => ((subjectFilter = b.dataset.f), draw())));
    $$('[data-start]', main).forEach((b) => {
      b.onclick = async () => {
        const a = assignments.find((x) => String(x.id) === b.dataset.start);
        const lines = [`Bài có ${a.question_count} câu.`];
        if (a.max_attempts > 0) lines.push(`Em còn ${a.attempts_left} lượt làm (bắt đầu là tính 1 lượt).`);
        if (a.close_at) lines.push(`Hạn nộp: ${fmtDate(a.close_at)}.`);
        lines.push('Bài làm được tự động lưu, em có thể làm tiếp sau.');
        if (await confirmBox(lines.join(' '), { ok: 'Bắt đầu', title: a.title })) location.hash = `#/bai/${a.id}`;
      };
    });
  };
  draw();
}

async function start(main, { id }) {
  const r = await post(`/api/student/assignments/${id}/start`);
  location.replace(`#/lam/${r.attempt_id}`);
}

// ------------------------------------------------------------ Làm bài
function isAnswered(q, v) {
  if (v === undefined || v === null) return false;
  if (q.type === 'mcq') return true;
  if (q.type === 'true_false') return Array.isArray(v) && v.some((x) => typeof x === 'boolean');
  return String(v).trim() !== '';
}

function inputFor(q, v) {
  if (q.type === 'mcq') {
    return `<div class="opts">${q.options
      .map((o, pos) => `<button type="button" class="opt ${v === o.i ? 'sel' : ''}" data-q="${q.id}" data-i="${o.i}">
        <span class="L">${LETTERS[pos]}</span><span class="T">${rich(o.text)}</span></button>`)
      .join('')}</div>`;
  }
  if (q.type === 'true_false') {
    const arr = Array.isArray(v) ? v : [];
    return `<div class="tf">${q.statements
      .map((s, i) => `<div class="tf-row"><div class="s"><b>${'abcd'[i]})</b>${rich(s)}</div>
        <div class="tf-btns"><button type="button" data-tf="${q.id}" data-k="${i}" data-v="1" class="${arr[i] === true ? 'on-t' : ''}">Đúng</button>
        <button type="button" data-tf="${q.id}" data-k="${i}" data-v="0" class="${arr[i] === false ? 'on-f' : ''}">Sai</button></div></div>`)
      .join('')}</div>`;
  }
  if (q.type === 'short') {
    return `<div style="margin-top:12px"><input class="input" data-text="${q.id}" value="${esc(v ?? '')}" maxlength="200"
      placeholder="${q.numeric ? 'Nhập số, ví dụ 12,5' : 'Nhập câu trả lời'}" ${q.numeric ? 'inputmode="decimal"' : ''} autocomplete="off"></div>`;
  }
  return `<div style="margin-top:12px"><textarea class="input" data-text="${q.id}" rows="6" placeholder="Em viết bài làm ở đây...">${esc(v ?? '')}</textarea></div>`;
}

function renderExam(main, data) {
  const qs = data.questions;
  const key = `attempt-${data.id}`;
  let responses = { ...(data.responses || {}) };
  try {
    const local = JSON.parse(localStorage.getItem(key) || 'null');
    if (local && Object.keys(local).length > Object.keys(responses).length) responses = { ...responses, ...local };
  } catch {}
  let dirty = false;
  let saving = false;
  const a = data.assignment;

  main.innerHTML = `
    <div class="exam-head">
      <div class="row between" style="margin-bottom:6px;flex-wrap:nowrap">
        <div style="min-width:0"><div class="small" style="color:${esc(a.subject.color)};font-weight:700">${esc(a.subject.icon)} ${esc(a.subject.name)}</div>
          <div style="font-weight:800">${esc(a.title)}</div></div>
        <div style="text-align:right;flex:none"><div class="small nowrap" id="count"></div><div class="save-state" id="save">Đã lưu</div></div>
      </div>
      <div class="progress"><div id="bar"></div></div>
      <div class="qnav" id="qnav">${qs.map((q, i) => `<button type="button" data-go="${q.id}">${i + 1}</button>`).join('')}</div>
    </div>
    ${a.close_at ? `<div class="alert info small" style="margin-bottom:12px">⏰ Hạn nộp: <b>${fmtDate(a.close_at)}</b> (${relTime(a.close_at)}). Hết giờ, bài sẽ tự nộp phần đã lưu.</div>` : ''}
    <div class="stack">${qs
      .map((q, i) => `<div class="card qcard" id="q-${q.id}"><div class="qhead"><span class="qnum">Câu ${i + 1}</span>${typeBadge(q.type)}</div>
        <div class="qcontent">${rich(q.content)}</div>${img(q.image_key)}${inputFor(q, responses[q.id])}</div>`)
      .join('')}</div>
    <div class="submit-bar"><button class="btn block ok" id="submit" style="font-size:1.05rem">📨 Nộp bài</button></div>`;
  typeset(main);

  const refresh = () => {
    let n = 0;
    qs.forEach((q) => {
      const done = isAnswered(q, responses[q.id]);
      if (done) n++;
      main.querySelector(`[data-go="${q.id}"]`).classList.toggle('done', done);
    });
    $('#count', main).textContent = `Đã làm ${n}/${qs.length} câu`;
    $('#bar', main).style.width = `${(n / qs.length) * 100}%`;
  };
  refresh();

  const saveEl = $('#save', main);
  const doSave = async () => {
    if (!dirty || saving) return;
    saving = true;
    saveEl.textContent = 'Đang lưu…';
    const snapshot = JSON.stringify(responses);
    try {
      const r = await put(`/api/student/attempts/${data.id}/answers`, { responses });
      if (JSON.stringify(responses) === snapshot) dirty = false;
      saveEl.textContent = `Đã lưu lúc ${new Date(r.saved_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}`;
    } catch (e) {
      if (e.status === 409) {
        dirty = false;
        toast(e.message, 'bad');
        location.reload();
        return;
      }
      saveEl.textContent = '⚠️ Chưa lưu được, đang thử lại…';
      setTimeout(() => save(), 5000);
    } finally {
      saving = false;
      if (dirty) save();
    }
  };
  const save = debounce(doSave, 1200);
  const changed = () => {
    dirty = true;
    saveEl.textContent = 'Chưa lưu…';
    try {
      localStorage.setItem(key, JSON.stringify(responses));
    } catch {}
    refresh();
    save();
  };

  main.addEventListener('click', (e) => {
    const opt = e.target.closest('[data-i]');
    if (opt) {
      const qid = opt.dataset.q;
      const i = Number(opt.dataset.i);
      responses[qid] = responses[qid] === i ? null : i;
      if (responses[qid] === null) delete responses[qid];
      $$(`[data-q="${qid}"]`, main).forEach((b) => b.classList.toggle('sel', Number(b.dataset.i) === responses[qid]));
      return changed();
    }
    const tf = e.target.closest('[data-tf]');
    if (tf) {
      const qid = tf.dataset.tf;
      const k = Number(tf.dataset.k);
      const val = tf.dataset.v === '1';
      const arr = Array.isArray(responses[qid]) ? responses[qid].slice() : [null, null, null, null];
      arr[k] = arr[k] === val ? null : val;
      responses[qid] = arr;
      $$(`[data-tf="${qid}"][data-k="${k}"]`, main).forEach((b) => {
        b.classList.toggle('on-t', b.dataset.v === '1' && arr[k] === true);
        b.classList.toggle('on-f', b.dataset.v === '0' && arr[k] === false);
      });
      return changed();
    }
    const g = e.target.closest('[data-go]');
    if (g) document.getElementById(`q-${g.dataset.go}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  main.addEventListener('input', (e) => {
    const t = e.target.closest('[data-text]');
    if (!t) return;
    if (t.value.trim()) responses[t.dataset.text] = t.value;
    else delete responses[t.dataset.text];
    changed();
  });

  const beforeUnload = (e) => {
    if (dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', beforeUnload);
  state.cleanup = async () => {
    window.removeEventListener('beforeunload', beforeUnload);
    save.cancel();
    if (dirty) await doSave();
  };

  $('#submit', main).onclick = async () => {
    const missing = qs.map((q, i) => (isAnswered(q, responses[q.id]) ? null : i + 1)).filter(Boolean);
    const partialTf = qs
      .map((q, i) => (q.type === 'true_false' && isAnswered(q, responses[q.id]) && responses[q.id].some((x) => typeof x !== 'boolean') ? i + 1 : null))
      .filter(Boolean);
    let msg = 'Em chắc chắn muốn nộp bài? Sau khi nộp sẽ không sửa được nữa.';
    if (missing.length) msg = `Em còn ${missing.length} câu chưa làm (câu ${missing.join(', ')}). ` + msg;
    if (partialTf.length) msg = `Câu ${partialTf.join(', ')} chưa chọn đủ 4 ý. ` + msg;
    if (!(await confirmBox(msg, { ok: 'Nộp bài', title: 'Nộp bài' }))) return;
    const btn = $('#submit', main);
    btn.disabled = true;
    btn.textContent = 'Đang nộp…';
    try {
      save.cancel();
      await post(`/api/student/attempts/${data.id}/submit`, { responses });
      dirty = false;
      try {
        localStorage.removeItem(key);
      } catch {}
      window.removeEventListener('beforeunload', beforeUnload);
      state.cleanup = null;
      toast('Đã nộp bài!', 'ok');
      await attempt(main, { id: data.id });
    } catch (e) {
      toast(e.message, 'bad');
      btn.disabled = false;
      btn.textContent = '📨 Nộp bài';
      if (e.status === 409) location.reload();
    }
  };
}

function renderResult(main, data) {
  const qs = data.questions;
  const auto = qs.filter((q) => q.type !== 'essay');
  const right = auto.filter((q) => q.points !== null && q.max_points && q.points >= q.max_points - 1e-9).length;
  const a = data.assignment;
  main.innerHTML = `
    <a class="back" href="#/">← Về danh sách bài</a>
    <div class="small" style="color:${esc(a.subject.color)};font-weight:700">${esc(a.subject.icon)} ${esc(a.subject.name)}</div>
    <h1>${esc(a.title)}</h1>
    <div class="muted small" style="margin-bottom:12px">Lần làm thứ ${data.attempt_no} · Nộp lúc ${fmtDate(data.submitted_at)}</div>
    ${resultHero(data)}
    <div class="card" style="margin-top:14px">
      <div class="row between"><div><b>Đúng hoàn toàn ${right}/${auto.length}</b> câu tự chấm${qs.length > auto.length ? ` · ${qs.length - auto.length} câu tự luận` : ''}</div>
        <div class="row">${data.can_retry ? `<button class="btn small" id="retry">🔁 Làm lại</button>` : ''}<a class="btn small secondary" href="#/">Về trang chủ</a></div></div>
      <div class="qnav">${qs.map((q) => `<button type="button" class="${navClass(q)}" data-go="${q.id}">${q.number}</button>`).join('')}</div>
    </div>
    <div class="stack" style="margin-top:14px">${qs.map((q) => resultCard(q)).join('')}</div>`;
  typeset(main);
  $$('[data-go]', main).forEach((b) => (b.onclick = () => document.getElementById(`q-${b.dataset.go}`).scrollIntoView({ behavior: 'smooth' })));
  const r = $('#retry', main);
  if (r) {
    r.onclick = async () => {
      if (await confirmBox('Làm lại sẽ dùng thêm 1 lượt. Điểm được tính theo cách cô đã chọn cho bài này.', { ok: 'Làm lại' })) {
        location.hash = `#/bai/${a.id}`;
      }
    };
  }
}

async function attempt(oldMain, { id }) {
  const data = await get(`/api/student/attempts/${id}`);
  // phần tử mới để bỏ hết sự kiện của màn hình trước
  const main = oldMain.cloneNode(false);
  oldMain.replaceWith(main);
  window.scrollTo(0, 0);
  if (data.status === 'in_progress') renderExam(main, data);
  else renderResult(main, data);
}

// ------------------------------------------------------------ Lịch sử
async function history(main) {
  const { attempts } = await get('/api/student/history');
  const scored = attempts.filter((a) => a.status === 'graded');
  const avg = scored.length ? scored.reduce((s, a) => s + a.total_score, 0) / scored.length : null;
  const best = scored.length ? Math.max(...scored.map((a) => a.total_score)) : null;
  const points = scored.map((a) => ({ v: a.total_score, label: a.title, short: new Date(a.submitted_at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) }));
  main.innerHTML = `
    <div class="page-head"><h1>📈 Kết quả của em</h1></div>
    <div class="grid stats">
      <div class="stat c1"><div class="v">${attempts.length}</div><div class="l">Lần nộp bài</div></div>
      <div class="stat c3"><div class="v">${fmtScore(avg)}</div><div class="l">Điểm trung bình</div></div>
      <div class="stat c2"><div class="v">${fmtScore(best)}</div><div class="l">Điểm cao nhất</div></div>
    </div>
    <div class="card" style="margin-top:14px"><h3>Tiến bộ theo thời gian</h3>${scoreChart(points)}</div>
    <div class="card" style="margin-top:14px"><h3>Các lần làm bài</h3>
      ${attempts.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>Bài</th><th class="hide-sm">Ngày nộp</th><th class="num">Điểm</th></tr></thead><tbody>
      ${attempts
        .slice()
        .reverse()
        .map((a) => `<tr class="clickable" data-href="#/lam/${a.id}"><td><span style="color:${esc(a.color)}">${esc(a.icon)}</span> <b>${esc(a.title)}</b>
          <div class="small muted">${esc(a.subject_name)} · lần ${a.attempt_no}<span class="hide-sm"></span></div></td>
          <td class="hide-sm nowrap">${fmtDate(a.submitted_at)}</td>
          <td class="num"><span class="badge ${a.status === 'pending_essay' ? 'warn' : scoreClass(a.total_score)}">${fmtScore(a.total_score)}${a.status === 'pending_essay' ? ' ⏳' : ''}</span></td></tr>`)
        .join('')}</tbody></table></div>` : '<div class="empty">Em chưa nộp bài nào.</div>'}
    </div>`;
  $$('[data-href]', main).forEach((tr) => (tr.onclick = () => (location.hash = tr.dataset.href)));
}

export const studentViews = { home, start, attempt, history };
