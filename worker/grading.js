// Chấm điểm — luôn chạy ở máy chủ.
import { parseNumber, normalizeText } from '../public/lib/questions.js';

export const round2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
const round4 = (x) => Math.round((x + Number.EPSILON) * 10000) / 10000;

export function pointsPerQuestion(count) {
  return count > 0 ? 10 / count : 0;
}

// q: { type, answer } (answer đã parse), response: giá trị HS gửi
// trả về { is_correct: 1|0|null, points: number|null }
export function gradeQuestion(q, response, maxPoints) {
  switch (q.type) {
    case 'mcq': {
      const r = response === null || response === undefined || response === '' ? null : Number(response);
      const ok = r !== null && r === q.answer;
      return { is_correct: ok ? 1 : 0, points: ok ? round4(maxPoints) : 0 };
    }
    case 'true_false': {
      const arr = Array.isArray(response) ? response : [];
      let right = 0;
      for (let i = 0; i < 4; i++) if (typeof arr[i] === 'boolean' && arr[i] === q.answer[i]) right++;
      return { is_correct: right === 4 ? 1 : 0, points: round4((maxPoints * right) / 4) };
    }
    case 'short': {
      const ok = matchShort(q.answer, response);
      return { is_correct: ok ? 1 : 0, points: ok ? round4(maxPoints) : 0 };
    }
    case 'essay':
      return { is_correct: null, points: null };
    default:
      return { is_correct: 0, points: 0 };
  }
}

export function matchShort(answer, response) {
  if (response === null || response === undefined || String(response).trim() === '') return false;
  const accepted = answer.accepted || [];
  if (answer.numeric) {
    const r = parseNumber(response);
    if (r !== null) {
      const tol = Number(answer.tolerance) || 0;
      for (const a of accepted) {
        const n = parseNumber(a);
        if (n !== null && Math.abs(n - r) <= tol + 1e-9) return true;
      }
      return false;
    }
  }
  const norm = normalizeText(response);
  return accepted.some((a) => normalizeText(a) === norm);
}

// questions: [{id, type, answer}], responses: {qid: value}
export function gradeAll(questions, responses) {
  const max = pointsPerQuestion(questions.length);
  let auto = 0;
  let hasEssay = false;
  const items = questions.map((q) => {
    const response = responses ? responses[q.id] : undefined;
    const g = gradeQuestion(q, response, max);
    if (q.type === 'essay') hasEssay = true;
    else auto += g.points;
    return { question_id: q.id, response: response ?? null, ...g, max_points: round4(max) };
  });
  return { items, autoScore: round2(auto), hasEssay, maxPoints: max };
}
