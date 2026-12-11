// Logic lượt làm bài dùng chung cho học sinh và giáo viên.
import { q, now, shuffle, parseJson } from './util.js';
import { gradeAll, round2 } from './grading.js';

export function parseQuestion(row) {
  return {
    id: row.id,
    position: row.position,
    type: row.type,
    content: row.content,
    options: parseJson(row.options_json),
    answer: parseJson(row.answer_json),
    explanation: row.explanation,
    image_key: row.image_key,
  };
}

export async function loadQuestions(db, exerciseId) {
  const rows = await q.all(db, `SELECT * FROM questions WHERE exercise_id = ? ORDER BY position, id`, exerciseId);
  return rows.map(parseQuestion);
}

// Tạo thứ tự câu hỏi + hoán vị phương án cho một lượt làm
export function buildOrder(questions, assignment) {
  const ids = questions.map((x) => x.id);
  const order = { q: assignment.shuffle_questions ? shuffle(ids) : ids, o: {} };
  for (const x of questions) {
    if (x.type === 'mcq') {
      const idx = x.options.map((_, i) => i);
      order.o[x.id] = assignment.shuffle_options ? shuffle(idx) : idx;
    }
  }
  return order;
}

function orderedQuestions(questions, order) {
  const byId = new Map(questions.map((x) => [x.id, x]));
  const list = (order.q || []).map((id) => byId.get(id)).filter(Boolean);
  // câu được thêm sau khi HS bắt đầu: nối vào cuối
  for (const x of questions) if (!order.q.includes(x.id)) list.push(x);
  return list;
}

// Đề gửi cho HS khi đang làm — KHÔNG có đáp án, KHÔNG có giải thích
export function studentQuestions(questions, order) {
  return orderedQuestions(questions, order).map((x) => {
    const base = { id: x.id, type: x.type, content: x.content, image_key: x.image_key };
    if (x.type === 'mcq') {
      const perm = order.o[x.id] || x.options.map((_, i) => i);
      base.options = perm.filter((i) => i < x.options.length).map((i) => ({ i, text: x.options[i] }));
    } else if (x.type === 'true_false') {
      base.statements = x.options;
    } else if (x.type === 'short') {
      base.numeric = Boolean(x.answer && x.answer.numeric);
    }
    return base;
  });
}

// Kết quả đầy đủ (sau khi nộp) — có đáp án và giải thích
export function resultQuestions(questions, order, answerRows) {
  const byQ = new Map(answerRows.map((r) => [r.question_id, r]));
  return orderedQuestions(questions, order).map((x, idx) => {
    const r = byQ.get(x.id) || {};
    const item = {
      id: x.id,
      number: idx + 1,
      type: x.type,
      content: x.content,
      image_key: x.image_key,
      answer: x.answer,
      explanation: x.explanation,
      response: parseJson(r.response_json),
      is_correct: r.is_correct ?? null,
      points: r.points ?? null,
      max_points: r.max_points ?? null,
      teacher_comment: r.teacher_comment ?? null,
    };
    if (x.type === 'mcq') {
      const perm = order.o[x.id] || x.options.map((_, i) => i);
      item.options = perm.filter((i) => i < x.options.length).map((i) => ({ i, text: x.options[i] }));
    } else if (x.type === 'true_false') {
      item.statements = x.options;
    }
    return item;
  });
}

// Chấm và chốt một lượt làm
export async function finalizeAttempt(db, attempt, questions, responses) {
  const g = gradeAll(questions, responses || {});
  const status = g.hasEssay ? 'pending_essay' : 'graded';
  const t = now();
  const stmts = [q.stmt(db, `DELETE FROM attempt_answers WHERE attempt_id = ?`, attempt.id)];
  for (const it of g.items) {
    stmts.push(
      q.stmt(
        db,
        `INSERT INTO attempt_answers(attempt_id,question_id,response_json,is_correct,points,max_points) VALUES(?,?,?,?,?,?)`,
        attempt.id,
        it.question_id,
        it.response === null ? null : JSON.stringify(it.response),
        it.is_correct,
        it.points,
        it.max_points,
      ),
    );
  }
  stmts.push(
    q.stmt(
      db,
      `UPDATE attempts SET status=?, submitted_at=?, auto_score=?, essay_score=?, total_score=?, draft_json=? WHERE id=? AND status='in_progress'`,
      status,
      t,
      g.autoScore,
      g.hasEssay ? null : 0,
      g.autoScore,
      JSON.stringify(responses || {}),
      attempt.id,
    ),
  );
  await db.batch(stmts);
  return { status, auto_score: g.autoScore };
}

// Bài đã quá giờ đóng: tự nộp các lượt còn dang dở (lấy bản nháp đã lưu)
export async function finalizeExpired(db, assignment) {
  if (!assignment.close_at || assignment.close_at > now()) return 0;
  const open = await q.all(db, `SELECT * FROM attempts WHERE assignment_id = ? AND status = 'in_progress'`, assignment.id);
  if (!open.length) return 0;
  const questions = await loadQuestions(db, assignment.exercise_id);
  for (const a of open) await finalizeAttempt(db, a, questions, parseJson(a.draft_json, {}));
  return open.length;
}

export async function finalizeExpiredForClass(db, classId) {
  const list = await q.all(
    db,
    `SELECT DISTINCT a.* FROM assignments a JOIN attempts t ON t.assignment_id = a.id
     WHERE a.class_id = ? AND a.close_at IS NOT NULL AND a.close_at < ? AND t.status = 'in_progress'`,
    classId,
    now(),
  );
  for (const a of list) await finalizeExpired(db, a);
}

export function windowStatus(a, t = now()) {
  if (a.open_at && t < a.open_at) return 'upcoming';
  if (a.close_at && t > a.close_at) return 'closed';
  return 'open';
}

// Điểm tính cho một HS ở một bài giao theo cách tính điểm
export function pickScore(attempts, policy) {
  const done = attempts.filter((a) => a.status !== 'in_progress');
  if (!done.length) return null;
  if (policy === 'latest') {
    return done.reduce((a, b) => ((b.submitted_at || 0) > (a.submitted_at || 0) ? b : a));
  }
  return done.reduce((a, b) => ((b.total_score ?? -1) > (a.total_score ?? -1) ? b : a));
}

export async function recomputeEssay(db, attemptId) {
  const rows = await q.all(
    db,
    `SELECT aa.points, q.type FROM attempt_answers aa JOIN questions q ON q.id = aa.question_id WHERE aa.attempt_id = ?`,
    attemptId,
  );
  let auto = 0, essay = 0, pending = false;
  for (const r of rows) {
    if (r.type === 'essay') {
      if (r.points === null || r.points === undefined) pending = true;
      else essay += r.points;
    } else auto += r.points || 0;
  }
  const status = pending ? 'pending_essay' : 'graded';
  await q.run(
    db,
    `UPDATE attempts SET auto_score=?, essay_score=?, total_score=?, status=? WHERE id=?`,
    round2(auto),
    round2(essay),
    round2(auto + essay),
    status,
    attemptId,
  );
  return { status, total_score: round2(auto + essay) };
}
