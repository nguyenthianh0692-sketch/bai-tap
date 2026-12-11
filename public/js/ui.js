// Tiện ích giao diện dùng chung
export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function html(str) {
  const t = document.createElement('template');
  t.innerHTML = str.trim();
  return t.content.firstElementChild;
}

// Văn bản có công thức + ảnh: escape rồi đổi [[img:key]] -> <img>, **đậm**, xuống dòng
export function rich(text) {
  let s = esc(text);
  s = s.replace(/\[\[img:([a-z0-9]+\.(?:png|jpe?g|gif|webp|svg))\]\]/gi, (_, k) => `<img src="/media/${k}" alt="Hình" loading="lazy">`);
  s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  return s.replace(/\n/g, '<br>');
}

export function img(key) {
  return key ? `<img class="qimg" src="/media/${esc(key)}" alt="Hình minh họa" loading="lazy">` : '';
}

let katexWaiting = null;
export function typeset(root) {
  const run = () => {
    if (!window.renderMathInElement) return false;
    try {
      window.renderMathInElement(root, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
        ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code', 'input'],
      });
    } catch (e) {
      console.warn(e);
    }
    return true;
  };
  if (!run()) {
    katexWaiting = katexWaiting || new Promise((res) => window.addEventListener('load', res, { once: true }));
    katexWaiting.then(run);
  }
  // phóng to ảnh khi bấm
  root.querySelectorAll('.qcontent img, img.qimg').forEach((im) => {
    im.onclick = () => {
      const lb = html(`<div class="lightbox"><img src="${im.src}" alt=""></div>`);
      lb.onclick = () => lb.remove();
      document.body.append(lb);
    };
  });
}

export function toast(msg, type = '') {
  const t = html(`<div class="toast ${type}">${esc(msg)}</div>`);
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), type === 'bad' ? 6000 : 3200);
}

const NUM = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
export const fmtScore = (n) => (n === null || n === undefined ? '–' : NUM.format(n));
export const fmtNum = (n, d = 2) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: d }).format(n);

const TZ = 'Asia/Ho_Chi_Minh';
export function fmtDate(ms, withTime = true) {
  if (!ms) return '';
  const d = new Date(ms);
  const opt = withTime
    ? { timeZone: TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }
    : { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' };
  return d.toLocaleString('vi-VN', opt);
}
export function fmtShort(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('vi-VN', { timeZone: TZ, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}
export function relTime(ms) {
  const diff = ms - Date.now();
  const abs = Math.abs(diff);
  const m = Math.round(abs / 60000);
  let s;
  if (m < 60) s = `${m} phút`;
  else if (m < 60 * 24) s = `${Math.round(m / 60)} giờ`;
  else s = `${Math.round(m / 1440)} ngày`;
  return diff > 0 ? `còn ${s}` : `${s} trước`;
}

// datetime-local <-> ms (theo giờ của máy, ở Việt Nam là GMT+7)
export function toLocalInput(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export function fromLocalInput(s) {
  if (!s) return null;
  const t = new Date(s).getTime();
  return Number.isFinite(t) ? t : null;
}

export function modal({ title, body, actions = [], wide = false, onOpen }) {
  return new Promise((resolve) => {
    const ov = html(`<div class="overlay" role="dialog" aria-modal="true">
      <div class="modal ${wide ? 'wide' : ''}">
        <div class="row between" style="margin-bottom:10px"><h2 style="margin:0">${esc(title)}</h2>
          <button class="icon-btn" data-x aria-label="Đóng">✕</button></div>
        <div class="modal-body"></div>
        <div class="modal-actions"></div>
      </div></div>`);
    const bodyEl = ov.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body;
    else if (body) bodyEl.append(body);
    const close = (v) => {
      ov.remove();
      document.removeEventListener('keydown', onKey);
      resolve(v);
    };
    const onKey = (e) => e.key === 'Escape' && close(null);
    document.addEventListener('keydown', onKey);
    ov.querySelector('[data-x]').onclick = () => close(null);
    ov.addEventListener('mousedown', (e) => e.target === ov && close(null));
    const bar = ov.querySelector('.modal-actions');
    for (const a of actions) {
      const b = html(`<button class="btn ${a.cls || ''}">${esc(a.label)}</button>`);
      b.onclick = async () => {
        if (!a.onClick) return close(a.value);
        b.disabled = true;
        try {
          const r = await a.onClick(bodyEl);
          if (r !== false) close(r === undefined ? a.value : r);
        } catch (e) {
          toast(e.message, 'bad');
        } finally {
          b.disabled = false;
        }
      };
      bar.append(b);
    }
    document.body.append(ov);
    typeset(bodyEl);
    if (onOpen) onOpen(bodyEl, close);
    const f = bodyEl.querySelector('input:not([type=hidden]):not([type=checkbox]),textarea,select');
    if (f && window.innerWidth > 700) f.focus();
  });
}

export function confirmBox(message, { ok = 'Đồng ý', danger = false, title = 'Xác nhận' } = {}) {
  return modal({
    title,
    body: `<p>${esc(message)}</p>`,
    actions: [
      { label: 'Hủy', cls: 'secondary', value: false },
      { label: ok, cls: danger ? 'danger' : '', value: true },
    ],
  });
}

export function download(bytes, filename, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFileName(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-zA-Z0-9 _.-]+/g, '-')
    .replace(/\s+/g, '_')
    .slice(0, 80);
}

export function debounce(fn, ms) {
  let t;
  const d = (...a) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...a), ms);
  };
  d.flush = (...a) => {
    clearTimeout(t);
    return fn(...a);
  };
  d.cancel = () => clearTimeout(t);
  return d;
}

export const loading = () => '<div class="loading"><div class="spinner"></div></div>';

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts[parts.length - 1] || '?')[0].toUpperCase();
}

export function scoreClass(s) {
  if (s === null || s === undefined) return 'gray';
  if (s >= 8) return 'ok';
  if (s >= 5) return 'warn';
  return 'bad';
}

// Biểu đồ đường điểm số (SVG)
export function scoreChart(points) {
  if (!points.length) return '<div class="empty small">Chưa có dữ liệu</div>';
  const W = 640, H = 220, L = 34, R = 12, T = 14, B = 30;
  const n = points.length;
  const x = (i) => (n === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (n - 1));
  const y = (v) => T + ((10 - v) * (H - T - B)) / 10;
  const grid = [0, 2, 4, 6, 8, 10]
    .map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#e4e7f5"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#6b7194">${v}</text>`)
    .join('');
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const dots = points
    .map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="5" fill="#fff" stroke="#4f5bff" stroke-width="3"><title>${esc(p.label)}: ${fmtScore(p.v)}</title></circle>`)
    .join('');
  const step = Math.ceil(n / 8);
  const labels = points
    .map((p, i) => (i % step === 0 || i === n - 1 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#6b7194">${esc(p.short)}</text>` : ''))
    .join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Biểu đồ điểm">${grid}
    <path d="${path}" fill="none" stroke="url(#lg)" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round"/>
    <defs><linearGradient id="lg" x1="0" x2="1"><stop offset="0" stop-color="#4f5bff"/><stop offset="1" stop-color="#d946ef"/></linearGradient></defs>
    ${dots}${labels}</svg>`;
}
