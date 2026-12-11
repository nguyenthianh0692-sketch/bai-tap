// Quy tắc dữ liệu câu hỏi — dùng chung cho trình duyệt và Worker.
// Dạng câu hỏi chuẩn (gửi lên API / lưu trong D1):
//   { type: 'mcq'|'true_false'|'short'|'essay', content, options, answer, explanation, image_key }
//   mcq        options: ["...", ...] (2–6)      answer: chỉ số đúng (0 = A)
//   true_false options: [4 mệnh đề a–d]         answer: [true,false,true,true]
//   short      options: null                    answer: { accepted: ["..."], numeric: bool, tolerance: số }
//   essay      options: null                    answer: { guide: "gợi ý chấm" }

export const TYPES = ['mcq', 'true_false', 'short', 'essay'];

export const TYPE_LABELS = {
  mcq: 'Trắc nghiệm',
  true_false: 'Đúng/Sai',
  short: 'Trả lời ngắn',
  essay: 'Tự luận',
};

export const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

// Đọc một số viết kiểu Việt Nam hoặc quốc tế: "331,2" "331.2" "1.234,5" "-0,5"
export function parseNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  let t = String(value).trim().replace(/\s+/g, '');
  if (!t) return null;
  if (t.includes(',') && t.includes('.')) {
    // 1.234,5 -> dấu chấm là phân cách nghìn
    t = t.replace(/\./g, '').replace(',', '.');
  } else {
    t = t.replace(',', '.');
  }
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function cleanStr(v) {
  return String(v ?? '').replace(/\r\n?/g, '\n').trim();
}

class QuestionError extends Error {}

// Kiểm tra và chuẩn hóa một câu hỏi. Ném lỗi (tiếng Việt) nếu không hợp lệ.
export function normalizeQuestion(q) {
  if (!q || typeof q !== 'object') throw new QuestionError('Câu hỏi không hợp lệ');
  const type = q.type;
  if (!TYPES.includes(type)) throw new QuestionError('Loại câu hỏi không hợp lệ');
  const content = cleanStr(q.content);
  if (!content && !q.image_key) throw new QuestionError('Thiếu nội dung câu hỏi');
  const explanation = cleanStr(q.explanation) || null;
  const image_key = q.image_key ? String(q.image_key) : null;
  if (image_key && !/^[a-z0-9]+\.(png|jpe?g|gif|webp|svg)$/i.test(image_key)) {
    throw new QuestionError('Mã ảnh không hợp lệ');
  }
  let options = null;
  let answer;

  if (type === 'mcq') {
    if (!Array.isArray(q.options)) throw new QuestionError('Thiếu các phương án A, B, C, D');
    options = q.options.map(cleanStr);
    while (options.length && !options[options.length - 1]) options.pop();
    if (options.length < 2) throw new QuestionError('Cần ít nhất 2 phương án');
    if (options.length > 6) throw new QuestionError('Tối đa 6 phương án (A–F)');
    if (options.some((o) => !o)) throw new QuestionError('Có phương án bị bỏ trống');
    answer = Number(q.answer);
    if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) {
      throw new QuestionError('Đáp án trắc nghiệm không khớp với các phương án');
    }
  } else if (type === 'true_false') {
    if (!Array.isArray(q.options) || q.options.length !== 4) {
      throw new QuestionError('Câu Đúng/Sai cần đủ 4 ý a, b, c, d');
    }
    options = q.options.map(cleanStr);
    if (options.some((o) => !o)) throw new QuestionError('Có ý a–d bị bỏ trống');
    if (!Array.isArray(q.answer) || q.answer.length !== 4 || q.answer.some((x) => typeof x !== 'boolean')) {
      throw new QuestionError('Đáp án Đúng/Sai cần đủ 4 giá trị Đ hoặc S');
    }
    answer = q.answer.slice();
  } else if (type === 'short') {
    const a = q.answer || {};
    const accepted = (Array.isArray(a.accepted) ? a.accepted : [a.accepted])
      .map(cleanStr)
      .filter(Boolean);
    if (!accepted.length) throw new QuestionError('Câu trả lời ngắn cần ít nhất 1 đáp án');
    const allNumeric = accepted.every((x) => parseNumber(x) !== null);
    const numeric = a.numeric === undefined ? allNumeric : Boolean(a.numeric) && allNumeric;
    let tolerance = parseNumber(a.tolerance ?? 0) ?? 0;
    if (tolerance < 0) tolerance = 0;
    answer = { accepted, numeric, tolerance: numeric ? tolerance : 0 };
  } else {
    const a = q.answer || {};
    answer = { guide: cleanStr(typeof a === 'string' ? a : a.guide) || '' };
  }
  return { type, content, options, answer, explanation, image_key };
}

export { QuestionError };

// Hiển thị đáp án đúng dạng chữ (cho trang kết quả, bảng xem trước)
export function answerText(q) {
  switch (q.type) {
    case 'mcq':
      return LETTERS[q.answer] ?? '?';
    case 'true_false':
      return q.answer.map((v, i) => `${'abcd'[i]}) ${v ? 'Đúng' : 'Sai'}`).join('  ');
    case 'short': {
      const s = q.answer.accepted.join(' hoặc ');
      return q.answer.numeric && q.answer.tolerance ? `${s} (sai số ±${q.answer.tolerance})` : s;
    }
    case 'essay':
      return q.answer.guide || '(Cô chấm tay)';
    default:
      return '';
  }
}
