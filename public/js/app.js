// Khởi động ứng dụng, đăng nhập, định tuyến
import { esc, html, toast, loading, initials, $ } from './ui.js';
import { get, post, setUnauthorizedHandler } from './api.js';
import { studentViews } from './student.js';
import { teacherViews } from './teacher.js';

export const state = { me: null, config: null, cleanup: null, pendingEssays: 0 };

const STUDENT_ROUTES = [
  ['', studentViews.home],
  ['bai/:id', studentViews.start],
  ['lam/:id', studentViews.attempt],
  ['lich-su', studentViews.history],
];
const TEACHER_ROUTES = [
  ['', teacherViews.dashboard],
  ['bai-tap', teacherViews.exercises],
  ['bai-tap/moi', teacherViews.importExercise],
  ['bai-tap/:id', teacherViews.exercise],
  ['giao-bai', teacherViews.assignments],
  ['giao-bai/:id', teacherViews.assignment],
  ['lop', teacherViews.classes],
  ['mon-hoc', teacherViews.subjects],
  ['cham-bai', teacherViews.essays],
  ['bai-lam/:id', teacherViews.attemptView],
  ['hoc-sinh/:id', teacherViews.studentHistory],
];
const TEACHER_NAV = [
  ['', '🏠', 'Tổng quan'],
  ['bai-tap', '📚', 'Bài tập'],
  ['giao-bai', '📤', 'Giao bài & điểm'],
  ['cham-bai', '✍️', 'Chấm tự luận'],
  ['lop', '👩‍🎓', 'Lớp & học sinh'],
  ['mon-hoc', '🎨', 'Môn học'],
];
const STUDENT_NAV = [
  ['', '📝', 'Bài tập'],
  ['lich-su', '📈', 'Kết quả của em'],
];

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, qs] = h.split('?');
  return { path: path.replace(/\/$/, ''), query: new URLSearchParams(qs || '') };
}

function match(routes, path) {
  for (const [pattern, view] of routes) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:([a-z]+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '$');
    const m = re.exec(path);
    if (m) {
      const params = {};
      keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { view, params };
    }
  }
  return null;
}

export function go(path) {
  location.hash = '#/' + path;
}

function layout() {
  const me = state.me;
  const nav = me.role === 'teacher' ? TEACHER_NAV : STUDENT_NAV;
  const sub = me.role === 'teacher' ? 'Giáo viên' : `Lớp ${esc(me.student.class_name)}`;
  const app = document.getElementById('app');
  app.innerHTML = `
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#/"><span class="brand-logo">📚</span>
          <span class="brand-text"><span>Bài tập trực tuyến</span><small>${esc(state.config.school)}</small></span></a>
        <span class="spacer"></span>
        <div class="user-chip"><span class="hide-sm" style="text-align:right;line-height:1.2"><b>${esc(me.name)}</b><br><small class="muted">${sub}</small></span>
          <span class="avatar">${me.picture ? `<img src="${esc(me.picture)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.textContent='${esc(initials(me.name))}'">` : esc(initials(me.name))}</span>
          <button class="btn ghost small" id="logout" title="Đăng xuất">Thoát</button></div>
      </div>
      <nav class="nav" id="nav">${nav
        .map(([p, icon, label]) => `<a href="#/${p}" data-p="${p}">${icon} ${esc(label)}${p === 'cham-bai' ? '<span class="badge hidden" id="pending-badge"></span>' : ''}</a>`)
        .join('')}</nav>
    </header>
    <main id="main"></main>`;
  $('#logout').onclick = async () => {
    try {
      await post('/api/auth/logout');
    } catch {}
    state.me = null;
    location.hash = '';
    renderLogin();
  };
}

export function updatePendingBadge(n) {
  state.pendingEssays = n;
  const b = document.getElementById('pending-badge');
  if (!b) return;
  b.textContent = n;
  b.classList.toggle('hidden', !n);
}

function setActiveNav(path) {
  const top = path.split('/')[0];
  document.querySelectorAll('#nav a').forEach((a) => {
    const p = a.dataset.p;
    a.classList.toggle('active', p === top || (p === 'giao-bai' && top === 'bai-lam') || (p === 'lop' && top === 'hoc-sinh') || (p === '' && top === 'lam' && false));
  });
}

async function route() {
  if (!state.me) return;
  if (state.cleanup) {
    try {
      await state.cleanup();
    } catch {}
    state.cleanup = null;
  }
  const { path, query } = parseHash();
  const routes = state.me.role === 'teacher' ? TEACHER_ROUTES : STUDENT_ROUTES;
  const m = match(routes, path);
  if (!document.getElementById('main')) layout();
  setActiveNav(path);
  const main = document.getElementById('main');
  main.innerHTML = loading();
  window.scrollTo(0, 0);
  if (!m) {
    main.innerHTML = `<div class="empty"><div class="big">🧭</div><p>Không tìm thấy trang này.</p><a class="btn" href="#/">Về trang chủ</a></div>`;
    return;
  }
  try {
    await m.view(main, m.params, query);
  } catch (e) {
    console.error(e);
    main.innerHTML = `<div class="empty"><div class="big">😕</div><p>${esc(e.message || 'Có lỗi xảy ra')}</p><a class="btn secondary" href="#/">Về trang chủ</a></div>`;
  }
}

function loadGsi() {
  return new Promise((resolve, reject) => {
    if (window.google && window.google.accounts) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Không tải được nút Đăng nhập Google. Kiểm tra kết nối mạng.'));
    document.head.append(s);
  });
}

function renderLogin(message = '') {
  document.getElementById('app').innerHTML = `
    <div class="login"><div class="card">
      <div class="logo">📚</div>
      <h1>Bài tập trực tuyến</h1>
      <div class="muted">${esc(state.config.school)}</div>
      <div class="subjects">🌏 📐 🔭 ⚗️</div>
      <p class="muted small">Đăng nhập bằng Gmail mà cô đã đăng ký cho em.</p>
      <div id="login-msg">${message ? `<div class="alert bad">${esc(message)}</div>` : ''}</div>
      <div id="gbtn"><div class="spinner"></div></div>
    </div></div>`;
  const cid = state.config.google_client_id;
  const box = document.getElementById('gbtn');
  if (!cid) {
    box.innerHTML = `<div class="alert">Chưa cấu hình <b>GOOGLE_CLIENT_ID</b>. Cô xem hướng dẫn trong README để điền mã này.</div>`;
    return;
  }
  loadGsi()
    .then(() => {
      window.google.accounts.id.initialize({
        client_id: cid,
        callback: async (resp) => {
          box.innerHTML = '<div class="spinner"></div>';
          try {
            await post('/api/auth/google', { credential: resp.credential });
            await boot();
          } catch (e) {
            renderLogin(e.message);
          }
        },
        ux_mode: 'popup',
      });
      box.innerHTML = '';
      window.google.accounts.id.renderButton(box, { theme: 'filled_blue', size: 'large', shape: 'pill', text: 'signin_with', locale: 'vi', width: 280 });
    })
    .catch((e) => (box.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`));
}

async function boot() {
  if (!state.config) state.config = await get('/api/config');
  try {
    state.me = await get('/api/me');
  } catch (e) {
    state.me = null;
    if (e.status !== 401) {
      document.getElementById('app').innerHTML = `<div class="login"><div class="card"><div class="big" style="font-size:40px">😕</div><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Thử lại</button></div></div>`;
      return;
    }
  }
  if (!state.me) return renderLogin();
  layout();
  route();
  if (state.me.role === 'teacher') {
    get('/api/teacher/essays/pending').then((r) => updatePendingBadge(r.attempts.length)).catch(() => {});
  }
}

setUnauthorizedHandler(() => {
  if (state.me) {
    state.me = null;
    toast('Phiên đăng nhập đã hết, hãy đăng nhập lại.', 'bad');
    renderLogin();
  }
});

window.addEventListener('hashchange', route);
boot().catch((e) => {
  document.getElementById('app').innerHTML = `<div class="login"><div class="card"><p>${esc(e.message)}</p><button class="btn" onclick="location.reload()">Thử lại</button></div></div>`;
});

export { html };
