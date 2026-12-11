// Chuyển file Excel / Word theo mẫu thành dữ liệu bài tập.
// Kết quả: { meta: {subject_name,title,lesson,grade,description}, questions: [...], errors: [...], warnings: [...] }
// Mỗi câu: { type, content, options, answer, explanation, imageName?, images?: [{name,mime,data}], source }
import { normalizeQuestion, LETTERS, parseNumber } from './questions.js';
import { readXlsx } from './xlsx.js';
import { readDocx } from './docx.js';

export function keyOf(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const TYPE_KEYS = {
  mcq: ['tn', 'tracnghiem', 'mcq', 'trn', 'tn1'],
  true_false: ['ds', 'dungsai', 'tf', 'truefalse', 'ds4'],
  short: ['tln', 'traloingan', 'ngan', 'dienso', 'diendapso', 'short'],
  essay: ['tl', 'tuluan', 'essay'],
};

export function parseType(s) {
  const k = keyOf(s);
  if (!k) return null;
  for (const [t, keys] of Object.entries(TYPE_KEYS)) if (keys.includes(k)) return t;
  return undefined;
}

export function parseTfAnswer(s) {
  let raw = String(s ?? '').trim();
  if (!raw) return null;
  let tokens = raw.split(/[,;|/\s]+/).filter(Boolean);
  // dạng "a-Đ" "a) S" "a:Đ"
  tokens = tokens.map((t) => t.replace(/^[a-dA-D]\s*[)\-.:=]\s*/, '')).filter(Boolean);
  if (tokens.length === 1 && /^[ĐđDdSsTtFf]{4}$/.test(tokens[0])) tokens = tokens[0].split('');
  const out = tokens.map((t) => {
    const k = keyOf(t);
    if (['d', 'dung', 't', 'true', '1', 'x'].includes(k)) return true;
    if (['s', 'sai', 'f', 'false', '0'].includes(k)) return false;
    return null;
  });
  if (out.length !== 4 || out.some((v) => v === null)) return null;
  return out;
}

export function parseMcqAnswer(s, options) {
  const raw = String(s ?? '').trim();
  if (!raw) return null;
  const m = /^([A-Fa-f])\s*[.)]?$/.exec(raw);
  if (m) return m[1].toUpperCase().charCodeAt(0) - 65;
  if (/^[1-6]$/.test(raw)) return Number(raw) - 1;
  const k = keyOf(raw);
  const i = options.findIndex((o) => keyOf(o) === k);
  return i >= 0 ? i : null;
}

export function parseShortAnswer(s) {
  let raw = String(s ?? '').trim();
  let tolerance = 0;
  const tm = /[~±]\s*([0-9.,]+)\s*$/.exec(raw);
  if (tm) {
    tolerance = parseNumber(tm[1]) ?? 0;
    raw = raw.slice(0, tm.index).trim();
  }
  const accepted = raw.split('|').map((x) => x.trim()).filter(Boolean);
  return { accepted, tolerance };
}

const stripOptPrefix = (s, lower) =>
  String(s ?? '').trim().replace(lower ? /^[a-d]\s*[).:]\s*/ : /^[A-F]\s*[.):]\s*/, '');

// Dựng câu hỏi chuẩn từ các phần thô; ném lỗi tiếng Việt nếu sai
function build(type, { content, options, answerRaw, explanation, starred }) {
  let q;
  if (type === 'mcq') {
    const opts = options.map((o) => String(o ?? '').trim());
    while (opts.length && !opts[opts.length - 1]) opts.pop();
    let ans = parseMcqAnswer(answerRaw, opts);
    if (ans === null && starred && starred.length === 1) ans = starred[0];
    if (ans === null) throw new Error(answerRaw ? `Đáp án "${answerRaw}" không khớp phương án nào` : 'Thiếu đáp án (ghi A, B, C hoặc D)');
    q = { type, content, options: opts, answer: ans, explanation };
  } else if (type === 'true_false') {
    let ans = parseTfAnswer(answerRaw);
    if (!ans && starred && !answerRaw) ans = [0, 1, 2, 3].map((i) => starred.includes(i));
    if (!ans) throw new Error(answerRaw ? `Đáp án Đúng/Sai "${answerRaw}" chưa đúng mẫu (ví dụ: Đ,S,Đ,Đ)` : 'Thiếu đáp án Đúng/Sai (ví dụ: Đ,S,Đ,Đ)');
    q = { type, content, options: options.map((o) => String(o ?? '').trim()), answer: ans, explanation };
  } else if (type === 'short') {
    const a = parseShortAnswer(answerRaw);
    if (!a.accepted.length) throw new Error('Thiếu đáp án cho câu trả lời ngắn');
    q = { type, content, options: null, answer: { accepted: a.accepted, tolerance: a.tolerance }, explanation };
  } else {
    q = { type: 'essay', content, options: null, answer: { guide: String(answerRaw ?? '').trim() }, explanation };
  }
  return normalizeQuestion(q);
}

// ------------------------------------------------------------------ Excel
const COLS = {
  stt: ['stt', 'cau', 'so'],
  type: ['loai', 'loaicau', 'dang', 'kieu'],
  content: ['noidung', 'noidungcauhoi', 'cauhoi', 'debai'],
  answer: ['dapan', 'dapandung', 'da'],
  explanation: ['giaithich', 'loigiai', 'huongdan'],
  image: ['anh', 'hinh', 'hinhanh', 'tenanh', 'tenfileanh'],
};

function findHeader(rows, required) {
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const keys = (rows[r] || []).map(keyOf);
    if (required.every((list) => keys.some((k) => list.includes(k)))) return r;
  }
  return -1;
}

function mapColumns(header) {
  const keys = header.map(keyOf);
  const map = {};
  for (const [name, list] of Object.entries(COLS)) {
    const i = keys.findIndex((k) => list.includes(k));
    if (i >= 0) map[name] = i;
  }
  map.opts = [];
  for (const L of ['a', 'b', 'c', 'd', 'e', 'f']) {
    const i = keys.findIndex((k) => k === L || k === 'phuongan' + L || k === 'y' + L || k === 'dapan' + L);
    if (i >= 0) map.opts.push(i);
  }
  return map;
}

const INFO_KEYS = {
  subject_name: ['monhoc', 'mon'],
  title: ['tenbaitap', 'tenbai', 'ten', 'tieude'],
  lesson: ['baihoc', 'bai', 'chude', 'chuong'],
  grade: ['khoi', 'lop', 'khoilop'],
  description: ['mota', 'ghichu', 'huongdanlambai'],
};

function readInfo(rows) {
  const meta = {};
  const put = (k, v) => {
    const kk = keyOf(k);
    for (const [field, list] of Object.entries(INFO_KEYS)) {
      if (list.includes(kk) && String(v ?? '').trim() && meta[field] === undefined) meta[field] = String(v).trim();
    }
  };
  // dạng 2 cột (Khóa | Giá trị)
  for (const row of rows) if (row && row.length >= 2) put(row[0], row[1]);
  // dạng hàng tiêu đề + hàng giá trị
  for (let r = 0; r + 1 < rows.length; r++) {
    const h = rows[r] || [];
    if (h.filter((x) => Object.values(INFO_KEYS).flat().includes(keyOf(x))).length >= 2) {
      h.forEach((k, i) => put(k, (rows[r + 1] || [])[i]));
      break;
    }
  }
  if (meta.grade !== undefined) meta.grade = parseInt(String(meta.grade), 10) || null;
  return meta;
}

export function parseExerciseSheets(book) {
  const errors = [];
  const warnings = [];
  const byKey = Object.fromEntries(book.sheetNames.map((n) => [keyOf(n), n]));
  let qName = byKey.cauhoi || byKey.cauhoi1 || byKey.de;
  let qRows = qName ? book.sheets[qName] : null;
  let hr = qRows ? findHeader(qRows, [COLS.type, COLS.content]) : -1;
  if (hr < 0) {
    for (const n of book.sheetNames) {
      const h = findHeader(book.sheets[n], [COLS.type, COLS.content]);
      if (h >= 0) {
        qName = n;
        qRows = book.sheets[n];
        hr = h;
        break;
      }
    }
  }
  if (hr < 0) {
    return { meta: {}, questions: [], errors: [{ where: 'File', message: 'Không tìm thấy bảng câu hỏi. Sheet "CauHoi" cần có các cột: STT | Loại | Nội dung | A | B | C | D | Đáp án | Giải thích | Ảnh' }], warnings };
  }
  const infoName = byKey.thongtin || byKey.thongtinbai || byKey.info;
  const meta = infoName ? readInfo(book.sheets[infoName]) : {};
  const cols = mapColumns(qRows[hr]);
  if (cols.answer === undefined) warnings.push('Không thấy cột "Đáp án"');
  const questions = [];
  for (let r = hr + 1; r < qRows.length; r++) {
    const row = qRows[r] || [];
    const get = (i) => (i === undefined ? '' : String(row[i] ?? '').trim());
    const content = get(cols.content);
    const typeRaw = get(cols.type);
    const opts = cols.opts.map((i) => get(i));
    if (!content && !typeRaw && opts.every((o) => !o) && !get(cols.answer)) continue;
    const where = `Dòng ${r + 1}`;
    try {
      let type = parseType(typeRaw);
      if (type === undefined) throw new Error(`Loại câu "${typeRaw}" không đúng (dùng TN, DS, TLN hoặc TL)`);
      if (type === null) {
        type = opts.filter(Boolean).length >= 2 ? 'mcq' : 'short';
        warnings.push(`${where}: thiếu cột Loại, tạm hiểu là ${type === 'mcq' ? 'TN' : 'TLN'}`);
      }
      const options = type === 'true_false' ? opts.slice(0, 4).map((o) => stripOptPrefix(o, true)) : opts.map((o) => stripOptPrefix(o, false));
      const q = build(type, { content, options, answerRaw: get(cols.answer), explanation: get(cols.explanation) });
      const img = get(cols.image);
      if (img) q.imageName = img;
      q.source = where;
      questions.push(q);
    } catch (e) {
      errors.push({ where, message: e.message });
    }
  }
  if (!questions.length && !errors.length) errors.push({ where: 'File', message: 'Chưa có câu hỏi nào trong bảng' });
  return { meta, questions, errors, warnings };
}

export async function parseExerciseXlsx(bytes) {
  return parseExerciseSheets(await readXlsx(bytes));
}

// ------------------------------------------------------------------ Word
const RE_QUESTION = /^(?:câu|cau)\s*(\d+)\s*(?:\[([^\]]*)\]|\(([^)]*)\))?\s*[.:)]?\s*(?:\[([^\]]*)\]\s*)?(.*)$/i;
const RE_ANSWER = /^(?:đáp án|dap an|đa|đ\/a)\s*(?:đúng)?\s*[:：]\s*(.*)$/i;
const RE_EXPLAIN = /^(?:giải thích|lời giải|hướng dẫn giải)\s*[:：]\s*(.*)$/i;
const RE_GUIDE = /^(?:gợi ý chấm|hướng dẫn chấm|gợi ý đáp án|đáp án gợi ý)\s*[:：]?\s*(.*)$/i;
const RE_UPPER = /^(\*?)\s*([A-F])\s*[.)]\s*(.*)$/;
const RE_LOWER = /^(\*?)\s*([a-d])\s*[).]\s*(.*)$/;

// Tách "A. Huế   B. Hà Nội   C. ...   D. ..." trên cùng một dòng
function splitInlineOptions(line, start = 0) {
  const marks = [];
  const re = /(^|\s)(\*?)([A-F])[.)]\s/g;
  let m;
  while ((m = re.exec(line))) {
    // chỉ nhận chữ cái đúng thứ tự tiếp theo (tránh nhầm chữ "A." giữa câu)
    if (m[3] === LETTERS[start + marks.length]) marks.push({ idx: m.index + m[1].length, star: m[2] === '*', letter: m[3] });
  }
  if (marks.length < 2 || marks[0].idx !== 0) return null;
  return marks.map((mk, i) => {
    const end = i + 1 < marks.length ? marks[i + 1].idx : line.length;
    const seg = line.slice(mk.idx, end).trim();
    return { star: mk.star, text: seg.replace(/^\*?\s*[A-F][.)]\s*/, '').trim() };
  });
}

function parseMetaLine(line, meta) {
  for (const part of line.split('|')) {
    const m = /^\s*([^:：]+)[:：]\s*(.+?)\s*$/.exec(part);
    if (!m) continue;
    const k = keyOf(m[1]);
    if (['mon', 'monhoc'].includes(k)) meta.subject_name = m[2];
    else if (['tenbaitap', 'ten', 'tieude'].includes(k)) meta.title = m[2];
    else if (['bai', 'baihoc', 'chude'].includes(k)) meta.lesson = m[2];
    else if (['khoi', 'lop'].includes(k)) meta.grade = parseInt(m[2], 10) || null;
    else if (['mota', 'ghichu'].includes(k)) meta.description = m[2];
  }
}

export function parseExerciseParagraphs(paragraphs, docWarnings = []) {
  const meta = {};
  const errors = [];
  const warnings = [...docWarnings];
  const raw = [];
  let cur = null;
  const finish = () => cur && raw.push(cur);

  let stopped = false;
  for (const p of paragraphs) {
    if (stopped) break;
    const lines = p.text.split('\n').map((l) => l.trim());
    // Dòng kẻ "-----" hoặc "———" (hoặc "HẾT") đánh dấu hết đề: phần sau bỏ qua
    if (cur && lines.some((l) => /^(?:[-—–_=*]{3,}|hết|-+\s*hết\s*-+)/i.test(l))) {
      stopped = true;
      break;
    }
    if (p.hasEquation) {
      warnings.push(`${cur ? 'Câu ' + cur.number : 'Phần đầu'}: có công thức Equation của Word — app không đọc được, hãy gõ dạng $...$`);
    }
    for (const line of lines) {
      if (!line) continue;
      const qm = RE_QUESTION.exec(line);
      if (qm) {
        finish();
        cur = {
          number: Number(qm[1]), typeRaw: qm[2] ?? qm[3] ?? qm[4] ?? null, content: [], upper: [], lower: [],
          answer: null, explain: [], guide: [], images: [], section: 'content',
        };
        if (qm[5]) cur.content.push(qm[5]);
        continue;
      }
      if (!cur) {
        parseMetaLine(line, meta);
        continue;
      }
      let m;
      if ((m = RE_GUIDE.exec(line))) {
        cur.section = 'guide';
        if (m[1]) cur.guide.push(m[1]);
        continue;
      }
      if ((m = RE_ANSWER.exec(line))) {
        cur.section = 'answer';
        cur.answer = m[1].trim();
        continue;
      }
      if ((m = RE_EXPLAIN.exec(line))) {
        cur.section = 'explain';
        if (m[1]) cur.explain.push(m[1]);
        continue;
      }
      if (cur.section === 'explain' || cur.section === 'answer') {
        cur.explain.push(line);
        cur.section = 'explain';
        continue;
      }
      if (cur.section === 'guide') {
        cur.guide.push(line);
        continue;
      }
      const inline = cur.lower.length === 0 ? splitInlineOptions(line, cur.upper.length) : null;
      if (inline) {
        cur.upper.push(...inline);
        cur.section = 'options';
        continue;
      }
      if ((m = RE_UPPER.exec(line)) && m[2] === LETTERS[cur.upper.length] && cur.lower.length === 0) {
        cur.upper.push({ star: m[1] === '*', text: m[3].trim() });
        cur.section = 'options';
        continue;
      }
      if ((m = RE_LOWER.exec(line)) && m[2] === 'abcd'[cur.lower.length] && cur.upper.length === 0) {
        cur.lower.push({ star: m[1] === '*', text: m[3].trim() });
        cur.section = 'options';
        continue;
      }
      if (cur.section === 'options') {
        const list = cur.upper.length ? cur.upper : cur.lower;
        list[list.length - 1].text += '\n' + line;
        continue;
      }
      cur.content.push(line);
    }
    if (p.images && p.images.length) {
      if (cur) cur.images.push(...p.images);
      else warnings.push('Có ảnh nằm trước Câu 1 — ảnh này bị bỏ qua');
    }
  }
  finish();

  const questions = [];
  for (const c of raw) {
    const where = `Câu ${c.number}`;
    try {
      let type = c.typeRaw !== null ? parseType(c.typeRaw) : null;
      if (type === undefined) throw new Error(`Loại câu "[${c.typeRaw}]" không đúng (dùng TN, DS, TLN hoặc TL)`);
      if (!type) {
        if (c.upper.length >= 2) type = 'mcq';
        else if (c.lower.length === 4) type = 'true_false';
        else if (c.guide.length || c.answer === null) type = 'essay';
        else type = 'short';
      }
      if (type === 'essay' || type === 'short') {
        // ý a), b)... hoặc A., B. trong câu tự luận/trả lời ngắn là một phần nội dung
        for (const o of c.lower.map((o, i) => `${'abcd'[i]}) ${o.text}`)) c.content.push(o);
        for (const o of c.upper.map((o, i) => `${LETTERS[i]}. ${o.text}`)) c.content.push(o);
      }
      const guideText = c.guide.join('\n');
      const answerRaw = type === 'essay' ? guideText || c.answer || '' : c.answer;
      const list = type === 'true_false' ? c.lower : c.upper;
      const starred = list.map((o, i) => (o.star ? i : -1)).filter((i) => i >= 0);
      const q = build(type, {
        content: c.content.join('\n'),
        options: list.map((o) => o.text),
        answerRaw: answerRaw ?? '',
        explanation: c.explain.join('\n'),
        starred,
      });
      if (c.images.length) q.images = c.images;
      q.source = where;
      questions.push(q);
    } catch (e) {
      errors.push({ where, message: e.message });
    }
  }
  if (!raw.length) errors.push({ where: 'File', message: 'Không tìm thấy câu hỏi nào. Mỗi câu cần bắt đầu bằng "Câu 1", "Câu 2"...' });
  // kiểm tra số thứ tự câu
  raw.forEach((c, i) => {
    if (i > 0 && c.number !== raw[i - 1].number + 1) warnings.push(`Số thứ tự câu nhảy từ Câu ${raw[i - 1].number} sang Câu ${c.number}`);
  });
  return { meta, questions, errors, warnings };
}

export async function parseExerciseDocx(bytes) {
  const doc = await readDocx(bytes);
  return parseExerciseParagraphs(doc.paragraphs, doc.warnings);
}

// ------------------------------------------------------------------ Danh sách lớp
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Excel hay tự đổi "8/6" thành ngày tháng -> đổi ngược lại (kiểu ngày/tháng của Việt Nam)
function fixClassName(v) {
  const s = String(v ?? '').trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const n = Math.floor(Number(s));
    if (n > 30000 && n < 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + n * 86400000);
      return { name: `${d.getUTCDate()}/${d.getUTCMonth() + 1}`, fixed: true };
    }
  }
  return { name: s.replace(/\s+/g, ''), fixed: false };
}

export function parseRosterSheets(book) {
  const errors = [];
  const warnings = [];
  const rows = [];
  const req = [['lop', 'tenlop'], ['hovaten', 'hoten', 'ten', 'hotenhocsinh'], ['gmail', 'email', 'mail', 'diachigmail', 'diachiemail']];
  let found = false;
  for (const name of book.sheetNames) {
    const data = book.sheets[name];
    const hr = findHeader(data, req);
    if (hr < 0) continue;
    found = true;
    const keys = data[hr].map(keyOf);
    const ci = req.map((list) => keys.findIndex((k) => list.includes(k)));
    for (let r = hr + 1; r < data.length; r++) {
      const row = data[r] || [];
      const cls = fixClassName(row[ci[0]]);
      const full_name = String(row[ci[1]] ?? '').trim().replace(/\s+/g, ' ');
      const email = String(row[ci[2]] ?? '').trim().toLowerCase();
      if (!cls.name && !full_name && !email) continue;
      const where = `${name} – dòng ${r + 1}`;
      if (!cls.name) errors.push({ where, message: 'Thiếu lớp' });
      else if (!full_name) errors.push({ where, message: 'Thiếu họ tên' });
      else if (!EMAIL_RE.test(email)) errors.push({ where, message: `Gmail "${email}" không hợp lệ` });
      else {
        if (cls.fixed) warnings.push(`${where}: Excel đã đổi tên lớp thành ngày tháng, app đọc lại là "${cls.name}" — cô kiểm tra giúp`);
        rows.push({ row: r + 1, class_name: cls.name, full_name, email });
      }
    }
  }
  if (!found) errors.push({ where: 'File', message: 'Không tìm thấy các cột "Lớp | Họ và tên | Gmail"' });
  const seen = new Map();
  for (const r of rows) {
    if (seen.has(r.email)) warnings.push(`Gmail ${r.email} bị lặp (dòng ${seen.get(r.email)} và ${r.row}) — dòng sau sẽ ghi đè`);
    seen.set(r.email, r.row);
  }
  return { rows, errors, warnings };
}

export async function parseRosterXlsx(bytes) {
  return parseRosterSheets(await readXlsx(bytes));
}
