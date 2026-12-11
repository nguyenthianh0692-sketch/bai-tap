import test from 'node:test';
import assert from 'node:assert/strict';
import { gradeQuestion, gradeAll, matchShort } from '../worker/grading.js';
import { normalizeQuestion, parseNumber } from '../public/lib/questions.js';

test('trắc nghiệm: đúng trọn điểm, sai/bỏ trống 0', () => {
  const q = { type: 'mcq', answer: 1 };
  assert.deepEqual(gradeQuestion(q, 1, 2.5), { is_correct: 1, points: 2.5 });
  assert.deepEqual(gradeQuestion(q, 0, 2.5), { is_correct: 0, points: 0 });
  assert.deepEqual(gradeQuestion(q, null, 2.5), { is_correct: 0, points: 0 });
  assert.deepEqual(gradeQuestion(q, '', 2.5), { is_correct: 0, points: 0 });
});

test('đúng/sai: 0–4 ý đúng chia tỉ lệ', () => {
  const q = { type: 'true_false', answer: [true, false, true, true] };
  const cases = [
    [[false, true, false, false], 0],
    [[true, true, false, false], 0.125],
    [[true, false, false, false], 0.25],
    [[true, false, true, false], 0.375],
    [[true, false, true, true], 0.5],
  ];
  for (const [resp, pts] of cases) assert.equal(gradeQuestion(q, resp, 0.5).points, pts);
  assert.equal(gradeQuestion(q, [true, false, true, true], 0.5).is_correct, 1);
  assert.equal(gradeQuestion(q, [true, null, true, true], 0.5).points, 0.375);
  assert.equal(gradeQuestion(q, undefined, 0.5).points, 0);
});

test('trả lời ngắn: dấu phẩy/chấm, sai số, nhiều đáp án, chữ có dấu', () => {
  const num = { accepted: ['331', '331,2'], numeric: true, tolerance: 0 };
  assert.ok(matchShort(num, '331'));
  assert.ok(matchShort(num, '331.2'));
  assert.ok(matchShort(num, ' 331,20 '));
  assert.ok(!matchShort(num, '330'));
  const tol = { accepted: ['3,14'], numeric: true, tolerance: 0.01 };
  assert.ok(matchShort(tol, '3.15'));
  assert.ok(!matchShort(tol, '3.16'));
  const txt = { accepted: ['Hà Nội', 'Ha Noi'], numeric: false, tolerance: 0 };
  assert.ok(matchShort(txt, '  hà   nội '));
  assert.ok(matchShort(txt, 'ha noi'));
  assert.ok(!matchShort(txt, 'Huế'));
  assert.ok(!matchShort(txt, ''));
  // NFD (gõ dấu kiểu tổ hợp) vẫn khớp
  assert.ok(matchShort(txt, 'Hà Nội'.normalize('NFD')));
});

test('parseNumber', () => {
  assert.equal(parseNumber('1.234,5'), 1234.5);
  assert.equal(parseNumber('-0,5'), -0.5);
  assert.equal(parseNumber('abc'), null);
  assert.equal(parseNumber(''), null);
});

test('chấm cả bài: thang 10 chia đều, tự luận chờ chấm', () => {
  const qs = [
    { id: 1, type: 'mcq', answer: 0 },
    { id: 2, type: 'true_false', answer: [true, true, false, false] },
    { id: 3, type: 'short', answer: { accepted: ['5'], numeric: true, tolerance: 0 } },
    { id: 4, type: 'essay', answer: { guide: '' } },
  ];
  const g = gradeAll(qs, { 1: 0, 2: [true, true, false, true], 3: '5,0', 4: 'bài viết' });
  assert.equal(g.maxPoints, 2.5);
  assert.equal(g.autoScore, 6.88); // 2,5 + 1,875 + 2,5 = 6,875 -> làm tròn 6,88
  assert.equal(g.hasEssay, true);
  assert.equal(g.items[3].points, null);
});

test('3 câu: làm tròn 2 chữ số', () => {
  const qs = [1, 2, 3].map((id) => ({ id, type: 'mcq', answer: 0 }));
  assert.equal(gradeAll(qs, { 1: 0, 2: 0, 3: 1 }).autoScore, 6.67);
});

test('normalizeQuestion: báo lỗi rõ ràng', () => {
  assert.throws(() => normalizeQuestion({ type: 'mcq', content: 'x', options: ['a', 'b'], answer: 3 }), /không khớp/);
  assert.throws(() => normalizeQuestion({ type: 'true_false', content: 'x', options: ['a', 'b', 'c'], answer: [true] }), /4 ý/);
  assert.throws(() => normalizeQuestion({ type: 'short', content: 'x', answer: { accepted: [] } }), /ít nhất 1/);
  const s = normalizeQuestion({ type: 'short', content: 'x', answer: { accepted: ['12', '12,5'] } });
  assert.equal(s.answer.numeric, true);
  const t = normalizeQuestion({ type: 'short', content: 'x', answer: { accepted: ['Mê Kông'] } });
  assert.equal(t.answer.numeric, false);
});
