// Hiển thị câu hỏi: xem trước (GV), kết quả (HS/GV)
import { esc, rich, img, fmtScore } from './ui.js';
import { TYPE_LABELS, LETTERS, answerText } from '../lib/questions.js';

const TYPE_BADGE = { mcq: '', true_false: 'warn', short: 'ok', essay: 'bad' };

export function typeBadge(t) {
  return `<span class="badge ${TYPE_BADGE[t] || ''}">${esc(TYPE_LABELS[t] || t)}</span>`;
}

function previewImages(q) {
  if (q._previewUrls) return q._previewUrls.map((u) => `<img class="qimg" src="${u}" alt="">`).join('');
  return img(q.image_key);
}

// Câu hỏi kèm đáp án (dành cho cô)
export function questionPreview(q, number, extra = '') {
  let body = '';
  if (q.type === 'mcq') {
    body = `<div class="opts">${q.options
      .map((o, i) => `<div class="opt ${i === q.answer ? 'correct' : ''}" disabled><span class="L">${LETTERS[i]}</span><span class="T">${rich(o)}</span></div>`)
      .join('')}</div>`;
  } else if (q.type === 'true_false') {
    body = `<div class="tf">${q.options
      .map((o, i) => `<div class="tf-row ${q.answer[i] ? 'r-ok' : 'r-bad'}"><div class="s"><b>${'abcd'[i]})</b>${rich(o)}</div>
        <span class="badge ${q.answer[i] ? 'ok' : 'bad'}">${q.answer[i] ? 'Đúng' : 'Sai'}</span></div>`)
      .join('')}</div>`;
  } else {
    body = `<div class="answer-box ok"><span class="k">${q.type === 'essay' ? 'Gợi ý chấm' : 'Đáp án'}</span>${rich(answerText(q)) || '<i class="muted">(chưa có)</i>'}</div>`;
  }
  const exp = q.explanation ? `<div class="explain"><b>💡 Giải thích:</b> ${rich(q.explanation)}</div>` : '';
  return `<div class="qprev">
    <div class="qhead"><span class="qnum">Câu ${number}</span>${typeBadge(q.type)}${extra}</div>
    <div class="qcontent">${rich(q.content)}</div>${previewImages(q)}${body}${exp}</div>`;
}

function responseText(item) {
  const r = item.response;
  if (r === null || r === undefined || r === '') return '<i class="muted">(bỏ trống)</i>';
  if (item.type === 'mcq') {
    const pos = item.options.findIndex((o) => o.i === r);
    return pos >= 0 ? LETTERS[pos] : '?';
  }
  return rich(String(r));
}

function statusBadge(item) {
  if (item.type === 'essay') {
    if (item.points === null || item.points === undefined) return '<span class="badge warn">⏳ Chờ cô chấm</span>';
  }
  if (item.points === null || item.points === undefined) return '';
  const full = item.max_points && item.points >= item.max_points - 1e-9;
  const cls = full ? 'ok' : item.points > 0 ? 'warn' : 'bad';
  const icon = full ? '✓' : item.points > 0 ? '◐' : '✗';
  return `<span class="badge ${cls}">${icon} ${fmtScore(item.points)}/${fmtScore(item.max_points)} điểm</span>`;
}

// Một câu trong trang kết quả. grading=true: cô nhập điểm tự luận/nhận xét
export function resultCard(item, { grading = false } = {}) {
  let body = '';
  if (item.type === 'mcq') {
    body = `<div class="opts">${item.options
      .map((o, pos) => {
        const isAns = o.i === item.answer;
        const chosen = o.i === item.response;
        const cls = isAns ? 'correct' : chosen ? 'wrong' : '';
        const tag = chosen ? `<span class="badge ${isAns ? 'ok' : 'bad'}" style="margin-left:auto">${grading ? 'HS chọn' : 'Em chọn'}</span>` : '';
        return `<div class="opt ${cls}" disabled><span class="L">${LETTERS[pos]}</span><span class="T">${rich(o.text)}</span>${tag}</div>`;
      })
      .join('')}</div>`;
  } else if (item.type === 'true_false') {
    const resp = Array.isArray(item.response) ? item.response : [];
    body = `<div class="tf">${item.statements
      .map((s, i) => {
        const r = resp[i];
        const ok = typeof r === 'boolean' && r === item.answer[i];
        const chosen = typeof r === 'boolean' ? (r ? 'Đúng' : 'Sai') : 'Bỏ trống';
        return `<div class="tf-row ${ok ? 'r-ok' : 'r-bad'}"><div class="s"><b>${'abcd'[i]})</b>${rich(s)}
          <div class="small muted">${grading ? 'HS' : 'Em'} chọn: <b>${chosen}</b> · Đáp án: <b>${item.answer[i] ? 'Đúng' : 'Sai'}</b></div></div>
          <span class="badge ${ok ? 'ok' : 'bad'}">${ok ? '✓' : '✗'}</span></div>`;
      })
      .join('')}</div>`;
  } else if (item.type === 'short') {
    const ok = item.is_correct === 1;
    body = `<div class="answer-box ${ok ? 'ok' : 'bad'}"><span class="k">${grading ? 'Học sinh trả lời' : 'Em trả lời'}</span>${responseText(item)}</div>
      ${ok ? '' : `<div class="answer-box ok"><span class="k">Đáp án đúng</span>${rich(answerText(item))}</div>`}`;
  } else {
    body = `<div class="answer-box"><span class="k">Bài làm</span><div class="essay-answer">${responseText(item)}</div></div>`;
    if (grading && item.answer && item.answer.guide) {
      body += `<div class="answer-box ok"><span class="k">Gợi ý chấm</span>${rich(item.answer.guide)}</div>`;
    }
  }
  const exp = item.explanation ? `<div class="explain"><b>💡 Giải thích:</b> ${rich(item.explanation)}</div>` : '';
  let comment = item.teacher_comment ? `<div class="alert info" style="margin-top:10px"><b>💬 Nhận xét của cô:</b> ${esc(item.teacher_comment)}</div>` : '';
  if (grading) {
    const pts = item.points === null || item.points === undefined ? '' : String(item.points).replace('.', ',');
    comment = `<div class="form-grid" style="margin-top:12px">
      ${item.type === 'essay' ? `<label class="field"><span>Điểm (tối đa ${fmtScore(item.max_points)})</span>
        <input class="input" data-points="${item.id}" inputmode="decimal" value="${esc(pts)}" placeholder="0 – ${fmtScore(item.max_points)}"></label>` : ''}
      <label class="field" style="grid-column:1/-1"><span>Nhận xét ${item.type === 'essay' ? '' : '(không bắt buộc)'}</span>
        <textarea class="input" data-comment="${item.id}" rows="2" placeholder="Nhận xét cho học sinh...">${esc(item.teacher_comment || '')}</textarea></label></div>`;
  }
  return `<div class="card qcard" id="q-${item.id}">
    <div class="qhead"><span class="qnum">Câu ${item.number}</span>${typeBadge(item.type)}<span class="spacer"></span>${statusBadge(item)}</div>
    <div class="qcontent">${rich(item.content)}</div>${img(item.image_key)}${body}${exp}${comment}</div>`;
}

export function navClass(item) {
  if (item.points === null || item.points === undefined) return item.type === 'essay' ? '' : 'bad';
  if (item.max_points && item.points >= item.max_points - 1e-9) return 'ok';
  return item.points > 0 ? 'half' : 'bad';
}

export function resultHero(att, { forTeacher = false } = {}) {
  const pending = att.status === 'pending_essay';
  const s = att.total_score;
  const cls = pending ? 'wait' : s >= 8 ? '' : s >= 5 ? 'mid' : 'low';
  const msg = pending
    ? forTeacher ? 'Còn câu tự luận chưa chấm' : 'Phần tự luận đang chờ cô chấm. Điểm có thể tăng thêm.'
    : s >= 9 ? 'Xuất sắc! 🎉' : s >= 8 ? 'Rất tốt! 👏' : s >= 6.5 ? 'Khá lắm, cố gắng thêm nhé! 💪' : s >= 5 ? 'Đạt yêu cầu, xem lại các câu sai nhé.' : 'Em hãy xem lại bài và làm lại nhé.';
  return `<div class="result-hero ${cls}">
    <div class="small" style="opacity:.9;font-weight:600">${pending ? 'Điểm phần tự chấm' : 'Điểm của ' + (forTeacher ? 'bài làm' : 'em')}</div>
    <div class="score">${fmtScore(s)}<small>/10</small></div>
    <div style="font-weight:600;margin-top:4px">${esc(msg)}</div></div>`;
}
