// API dành cho học sinh
import { q, json, fail, readJson, now, toInt, parseJson } from './util.js';
import {
  loadQuestions, buildOrder, studentQuestions, resultQuestions, finalizeAttempt,
  finalizeExpired, finalizeExpiredForClass, windowStatus, pickScore,
} from './attempts.js';

async function getAssignmentForStudent(db, user, id) {
  const a = await q.first(
    db,
    `SELECT a.*, e.title, e.lesson, s.name AS subject_name, s.color, s.icon
     FROM assignments a JOIN exercises e ON e.id = a.exercise_id JOIN subjects s ON s.id = e.subject_id
     WHERE a.id = ?`,
    id,
  );
  if (!a || a.class_id !== user.student.class_id) fail(404, 'Không tìm thấy bài tập');
  return a;
}

async function getOwnAttempt(db, user, id) {
  const t = await q.first(db, `SELECT * FROM attempts WHERE id = ?`, id);
  if (!t || t.student_id !== user.student.id) fail(404, 'Không tìm thấy bài làm');
  return t;
}

function cleanResponses(raw, questions) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  const byId = new Map(questions.map((x) => [x.id, x]));
  for (const [k, v] of Object.entries(raw)) {
    const x = byId.get(Number(k));
    if (!x || v === null || v === undefined) continue;
    if (x.type === 'mcq') {
      const n = Number(v);
      if (Number.isInteger(n) && n >= 0 && n < x.options.length) out[x.id] = n;
    } else if (x.type === 'true_false') {
      if (Array.isArray(v)) out[x.id] = [0, 1, 2, 3].map((i) => (typeof v[i] === 'boolean' ? v[i] : null));
    } else {
      const s = String(v).slice(0, x.type === 'essay' ? 20000 : 500);
      if (s.trim()) out[x.id] = s;
    }
  }
  return out;
}

export const studentRoutes = [
  ['GET', '/api/student/assignments', async (req, env, p, user) => {
    const db = env.DB;
    await finalizeExpiredForClass(db, user.student.class_id);
    const list = await q.all(
      db,
      `SELECT a.*, e.title, e.lesson, e.grade, e.subject_id, s.name AS subject_name, s.color, s.icon, s.sort_order,
         (SELECT COUNT(*) FROM questions x WHERE x.exercise_id = e.id) AS question_count
       FROM assignments a JOIN exercises e ON e.id = a.exercise_id JOIN subjects s ON s.id = e.subject_id
       WHERE a.class_id = ? ORDER BY COALESCE(a.close_at, 9e15), a.id DESC`,
      user.student.class_id,
    );
    const attempts = await q.all(
      db,
      `SELECT id, assignment_id, attempt_no, status, total_score, submitted_at FROM attempts WHERE student_id = ?`,
      user.student.id,
    );
    const t = now();
    const items = list.map((a) => {
      const mine = attempts.filter((x) => x.assignment_id === a.id);
      const inProgress = mine.find((x) => x.status === 'in_progress');
      const scoreAttempt = pickScore(mine, a.score_policy);
      const used = mine.length;
      const left = a.max_attempts > 0 ? Math.max(0, a.max_attempts - used) : null;
      return {
        id: a.id, title: a.title, lesson: a.lesson, grade: a.grade,
        subject: { id: a.subject_id, name: a.subject_name, color: a.color, icon: a.icon, sort_order: a.sort_order },
        question_count: a.question_count, open_at: a.open_at, close_at: a.close_at,
        max_attempts: a.max_attempts, attempts_used: used, attempts_left: left,
        window: windowStatus(a, t),
        in_progress_attempt_id: inProgress ? inProgress.id : null,
        score: scoreAttempt ? scoreAttempt.total_score : null,
        score_status: scoreAttempt ? scoreAttempt.status : null,
        last_attempt_id: mine.filter((x) => x.status !== 'in_progress').sort((x, y) => (y.submitted_at || 0) - (x.submitted_at || 0))[0]?.id ?? null,
      };
    });
    return json({ assignments: items });
  }],

  ['POST', '/api/student/assignments/:id/start', async (req, env, p, user) => {
    const db = env.DB;
    const a = await getAssignmentForStudent(db, user, toInt(p.id));
    await finalizeExpired(db, a);
    const existing = await q.first(
      db,
      `SELECT id FROM attempts WHERE assignment_id = ? AND student_id = ? AND status = 'in_progress'`,
      a.id, user.student.id,
    );
    if (existing) return json({ attempt_id: existing.id, resumed: true });
    const w = windowStatus(a);
    if (w === 'upcoming') fail(403, 'Bài này chưa đến giờ mở');
    if (w === 'closed') fail(403, 'Bài này đã hết hạn nộp');
    const used = (await q.first(db, `SELECT COUNT(*) AS n FROM attempts WHERE assignment_id = ? AND student_id = ?`, a.id, user.student.id)).n;
    if (a.max_attempts > 0 && used >= a.max_attempts) fail(403, 'Em đã dùng hết số lượt làm bài này');
    const questions = await loadQuestions(db, a.exercise_id);
    if (!questions.length) fail(400, 'Bài tập chưa có câu hỏi');
    const order = buildOrder(questions, a);
    const r = await q.run(
      db,
      `INSERT INTO attempts(assignment_id, student_id, attempt_no, order_json, draft_json, started_at, status)
       VALUES(?,?,?,?,?,?, 'in_progress')`,
      a.id, user.student.id, used + 1, JSON.stringify(order), '{}', now(),
    );
    return json({ attempt_id: r.meta.last_row_id, resumed: false });
  }],

  ['GET', '/api/student/attempts/:id', async (req, env, p, user) => {
    const db = env.DB;
    let t = await getOwnAttempt(db, user, toInt(p.id));
    const a = await getAssignmentForStudent(db, user, t.assignment_id);
    if (t.status === 'in_progress' && (await finalizeExpired(db, a))) {
      t = await getOwnAttempt(db, user, t.id);
    }
    const questions = await loadQuestions(db, a.exercise_id);
    const order = parseJson(t.order_json, { q: [], o: {} });
    const header = {
      id: t.id, attempt_no: t.attempt_no, status: t.status, started_at: t.started_at, saved_at: t.saved_at,
      submitted_at: t.submitted_at, auto_score: t.auto_score, essay_score: t.essay_score, total_score: t.total_score,
      assignment: {
        id: a.id, title: a.title, lesson: a.lesson, close_at: a.close_at, max_attempts: a.max_attempts,
        subject: { name: a.subject_name, color: a.color, icon: a.icon },
      },
    };
    if (t.status === 'in_progress') {
      return json({ ...header, questions: studentQuestions(questions, order), responses: parseJson(t.draft_json, {}) });
    }
    const rows = await q.all(db, `SELECT * FROM attempt_answers WHERE attempt_id = ?`, t.id);
    const used = (await q.first(db, `SELECT COUNT(*) AS n FROM attempts WHERE assignment_id = ? AND student_id = ?`, a.id, user.student.id)).n;
    const canRetry = windowStatus(a) === 'open' && (a.max_attempts === 0 || used < a.max_attempts);
    return json({ ...header, can_retry: canRetry, questions: resultQuestions(questions, order, rows) });
  }],

  ['PUT', '/api/student/attempts/:id/answers', async (req, env, p, user) => {
    const db = env.DB;
    const t = await getOwnAttempt(db, user, toInt(p.id));
    if (t.status !== 'in_progress') fail(409, 'Bài đã nộp, không sửa được nữa');
    const a = await getAssignmentForStudent(db, user, t.assignment_id);
    if (windowStatus(a) === 'closed') {
      await finalizeExpired(db, a);
      fail(409, 'Bài đã hết hạn và được tự động nộp');
    }
    const body = await readJson(req);
    const questions = await loadQuestions(db, a.exercise_id);
    const responses = cleanResponses(body.responses, questions);
    const saved = now();
    await q.run(db, `UPDATE attempts SET draft_json = ?, saved_at = ? WHERE id = ? AND status = 'in_progress'`, JSON.stringify(responses), saved, t.id);
    return json({ ok: true, saved_at: saved });
  }],

  ['POST', '/api/student/attempts/:id/submit', async (req, env, p, user) => {
    const db = env.DB;
    const t = await getOwnAttempt(db, user, toInt(p.id));
    if (t.status !== 'in_progress') fail(409, 'Bài này đã được nộp rồi');
    const a = await getAssignmentForStudent(db, user, t.assignment_id);
    const questions = await loadQuestions(db, a.exercise_id);
    let responses;
    if (windowStatus(a) === 'closed') {
      // quá hạn: chỉ chấm phần đã lưu trước giờ đóng
      responses = parseJson(t.draft_json, {});
    } else {
      const body = await readJson(req);
      responses = cleanResponses(body.responses, questions);
    }
    const r = await finalizeAttempt(db, t, questions, responses);
    return json({ ok: true, attempt_id: t.id, ...r });
  }],

  ['GET', '/api/student/history', async (req, env, p, user) => {
    const rows = await q.all(
      env.DB,
      `SELECT t.id, t.attempt_no, t.status, t.total_score, t.submitted_at, t.started_at,
         e.title, e.lesson, s.name AS subject_name, s.color, s.icon, a.id AS assignment_id
       FROM attempts t JOIN assignments a ON a.id = t.assignment_id JOIN exercises e ON e.id = a.exercise_id
       JOIN subjects s ON s.id = e.subject_id
       WHERE t.student_id = ? AND t.status != 'in_progress' ORDER BY t.submitted_at`,
      user.student.id,
    );
    return json({ attempts: rows });
  }],
];
