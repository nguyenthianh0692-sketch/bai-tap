// API dành cho giáo viên
import { q, json, fail, readJson, now, toInt, optInt, str, parseJson, HttpError } from './util.js';
import { normalizeQuestion, QuestionError } from '../public/lib/questions.js';
import {
  loadQuestions, resultQuestions, finalizeExpired, windowStatus, pickScore, recomputeEssay,
} from './attempts.js';
import { round2 } from './grading.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COLOR_RE = /^#[0-9a-f]{6}$/i;

function vq(q0, label) {
  try {
    return normalizeQuestion(q0);
  } catch (e) {
    if (e instanceof QuestionError) throw new HttpError(400, `${label}: ${e.message}`);
    throw e;
  }
}

function questionInsert(db, exerciseId, position, x) {
  return q.stmt(
    db,
    `INSERT INTO questions(exercise_id, position, type, content, options_json, answer_json, explanation, image_key)
     VALUES(?,?,?,?,?,?,?,?)`,
    exerciseId, position, x.type, x.content,
    x.options ? JSON.stringify(x.options) : null, JSON.stringify(x.answer), x.explanation, x.image_key,
  );
}

async function getAssignment(db, id) {
  const a = await q.first(
    db,
    `SELECT a.*, e.title, e.lesson, e.grade, c.name AS class_name, s.name AS subject_name, s.color, s.icon
     FROM assignments a JOIN exercises e ON e.id = a.exercise_id JOIN classes c ON c.id = a.class_id
     JOIN subjects s ON s.id = e.subject_id WHERE a.id = ?`,
    id,
  );
  if (!a) fail(404, 'Không tìm thấy lượt giao bài');
  return a;
}

function assignmentSettings(b) {
  const open_at = optInt(b.open_at);
  const close_at = optInt(b.close_at);
  if (open_at && close_at && close_at <= open_at) fail(400, 'Giờ đóng bài phải sau giờ mở bài');
  let max_attempts = optInt(b.max_attempts);
  if (max_attempts === null || max_attempts < 0) max_attempts = 1;
  if (max_attempts > 100) max_attempts = 100;
  return {
    open_at, close_at, max_attempts,
    shuffle_questions: b.shuffle_questions === false || b.shuffle_questions === 0 ? 0 : 1,
    shuffle_options: b.shuffle_options === false || b.shuffle_options === 0 ? 0 : 1,
    score_policy: b.score_policy === 'latest' ? 'latest' : 'highest',
  };
}

async function upsertSubjectByName(db, name) {
  const n = str(name, 60);
  if (!n) fail(400, 'Thiếu tên môn học');
  const found = await q.first(db, `SELECT id FROM subjects WHERE name = ? COLLATE NOCASE`, n);
  if (found) return found.id;
  const r = await q.run(db, `INSERT INTO subjects(name, color, icon, sort_order) VALUES(?, '#6366f1', '📘', 99)`, n);
  return r.meta.last_row_id;
}

export const teacherRoutes = [
  // ---------- Tổng quan ----------
  ['GET', '/api/teacher/dashboard', async (req, env) => {
    const db = env.DB;
    const t = now();
    const [openCount, pending, students, exercises, classes] = await Promise.all([
      q.first(db, `SELECT COUNT(*) AS n FROM assignments WHERE (open_at IS NULL OR open_at <= ?) AND (close_at IS NULL OR close_at >= ?)`, t, t),
      q.first(db, `SELECT COUNT(*) AS n FROM attempts WHERE status = 'pending_essay'`),
      q.first(db, `SELECT COUNT(*) AS n FROM students WHERE active = 1`),
      q.first(db, `SELECT COUNT(*) AS n FROM exercises`),
      q.all(
        db,
        `SELECT c.id, c.name,
           (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS student_count,
           (SELECT COUNT(*) FROM assignments a WHERE a.class_id = c.id) AS assignment_count,
           (SELECT AVG(t.total_score) FROM attempts t JOIN assignments a ON a.id = t.assignment_id
              WHERE a.class_id = c.id AND t.status = 'graded') AS avg_score
         FROM classes c ORDER BY c.name`,
      ),
    ]);
    const recent = await q.all(
      db,
      `SELECT t.id, t.total_score, t.status, t.submitted_at, st.full_name, c.name AS class_name, e.title
       FROM attempts t JOIN students st ON st.id = t.student_id JOIN classes c ON c.id = st.class_id
       JOIN assignments a ON a.id = t.assignment_id JOIN exercises e ON e.id = a.exercise_id
       WHERE t.status != 'in_progress' ORDER BY t.submitted_at DESC LIMIT 8`,
    );
    return json({
      open_assignments: openCount.n, pending_essays: pending.n, students: students.n, exercises: exercises.n,
      classes: classes.map((c) => ({ ...c, avg_score: c.avg_score === null ? null : round2(c.avg_score) })),
      recent,
    });
  }],

  // ---------- Môn học ----------
  ['GET', '/api/teacher/subjects', async (req, env) => {
    const rows = await q.all(
      env.DB,
      `SELECT s.*, (SELECT COUNT(*) FROM exercises e WHERE e.subject_id = s.id) AS exercise_count
       FROM subjects s ORDER BY s.sort_order, s.name`,
    );
    return json({ subjects: rows });
  }],
  ['POST', '/api/teacher/subjects', async (req, env) => {
    const b = await readJson(req);
    const name = str(b.name, 60);
    if (!name) fail(400, 'Hãy nhập tên môn học');
    const color = COLOR_RE.test(b.color || '') ? b.color : '#3b82f6';
    const icon = str(b.icon, 8) || '📘';
    const dup = await q.first(env.DB, `SELECT id FROM subjects WHERE name = ? COLLATE NOCASE`, name);
    if (dup) fail(409, 'Môn học này đã có');
    const r = await q.run(env.DB, `INSERT INTO subjects(name,color,icon,sort_order) VALUES(?,?,?,?)`, name, color, icon, optInt(b.sort_order) ?? 50);
    return json({ id: r.meta.last_row_id });
  }],
  ['PUT', '/api/teacher/subjects/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const b = await readJson(req);
    const name = str(b.name, 60);
    if (!name) fail(400, 'Hãy nhập tên môn học');
    const dup = await q.first(env.DB, `SELECT id FROM subjects WHERE name = ? COLLATE NOCASE AND id != ?`, name, id);
    if (dup) fail(409, 'Đã có môn học khác trùng tên');
    await q.run(
      env.DB,
      `UPDATE subjects SET name=?, color=?, icon=?, sort_order=COALESCE(?, sort_order) WHERE id=?`,
      name, COLOR_RE.test(b.color || '') ? b.color : '#3b82f6', str(b.icon, 8) || '📘', optInt(b.sort_order), id,
    );
    return json({ ok: true });
  }],
  ['DELETE', '/api/teacher/subjects/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const used = await q.first(env.DB, `SELECT COUNT(*) AS n FROM exercises WHERE subject_id = ?`, id);
    if (used.n) fail(409, `Môn này đang có ${used.n} bài tập. Hãy xóa hoặc chuyển các bài tập sang môn khác trước.`);
    await q.run(env.DB, `DELETE FROM subjects WHERE id = ?`, id);
    return json({ ok: true });
  }],

  // ---------- Lớp & học sinh ----------
  ['GET', '/api/teacher/classes', async (req, env) => {
    const rows = await q.all(
      env.DB,
      `SELECT c.*, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.active = 1) AS student_count
       FROM classes c ORDER BY c.grade, c.name`,
    );
    return json({ classes: rows });
  }],
  ['POST', '/api/teacher/classes', async (req, env) => {
    const b = await readJson(req);
    const name = str(b.name, 30);
    if (!name) fail(400, 'Hãy nhập tên lớp');
    const dup = await q.first(env.DB, `SELECT id FROM classes WHERE name = ?`, name);
    if (dup) fail(409, 'Lớp này đã có');
    const grade = optInt(b.grade) ?? optInt(name.split('/')[0]);
    const r = await q.run(env.DB, `INSERT INTO classes(name, grade, school_year) VALUES(?,?,?)`, name, grade, str(b.school_year, 20) || null);
    return json({ id: r.meta.last_row_id });
  }],
  ['PUT', '/api/teacher/classes/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const b = await readJson(req);
    const name = str(b.name, 30);
    if (!name) fail(400, 'Hãy nhập tên lớp');
    const dup = await q.first(env.DB, `SELECT id FROM classes WHERE name = ? AND id != ?`, name, id);
    if (dup) fail(409, 'Đã có lớp khác trùng tên');
    await q.run(env.DB, `UPDATE classes SET name=?, grade=?, school_year=? WHERE id=?`, name, optInt(b.grade) ?? optInt(name.split('/')[0]), str(b.school_year, 20) || null, id);
    return json({ ok: true });
  }],
  ['DELETE', '/api/teacher/classes/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const st = await q.first(env.DB, `SELECT COUNT(*) AS n FROM students WHERE class_id = ?`, id);
    const as = await q.first(env.DB, `SELECT COUNT(*) AS n FROM assignments WHERE class_id = ?`, id);
    if (st.n || as.n) fail(409, 'Lớp còn học sinh hoặc bài đã giao nên chưa xóa được');
    await q.run(env.DB, `DELETE FROM classes WHERE id = ?`, id);
    return json({ ok: true });
  }],
  ['GET', '/api/teacher/classes/:id/students', async (req, env, p) => {
    const rows = await q.all(
      env.DB,
      `SELECT s.id, s.email, s.full_name, s.class_id, s.active, s.last_login_at,
         (SELECT COUNT(*) FROM attempts t WHERE t.student_id = s.id AND t.status != 'in_progress') AS attempt_count
       FROM students s WHERE s.class_id = ? ORDER BY s.active DESC, s.full_name`,
      toInt(p.id),
    );
    return json({ students: rows });
  }],
  ['POST', '/api/teacher/roster/import', async (req, env) => {
    const db = env.DB;
    const b = await readJson(req);
    const rows = Array.isArray(b.rows) ? b.rows : [];
    if (!rows.length) fail(400, 'Danh sách trống');
    if (rows.length > 3000) fail(400, 'Danh sách quá dài (tối đa 3000 học sinh mỗi lần)');
    const classes = new Map((await q.all(db, `SELECT id, name FROM classes`)).map((c) => [c.name, c.id]));
    let classesCreated = 0;
    const errors = [];
    const valid = [];
    rows.forEach((r, i) => {
      const cls = str(r.class_name, 30);
      const name = str(r.full_name, 120);
      const email = str(r.email, 200).toLowerCase();
      if (!cls || !name || !EMAIL_RE.test(email)) errors.push({ row: r.row ?? i + 1, message: 'Thiếu lớp, họ tên hoặc Gmail sai' });
      else valid.push({ cls, name, email });
    });
    for (const v of valid) {
      if (!classes.has(v.cls)) {
        const r = await q.run(db, `INSERT INTO classes(name, grade) VALUES(?, ?)`, v.cls, optInt(v.cls.split('/')[0]));
        classes.set(v.cls, r.meta.last_row_id);
        classesCreated++;
      }
    }
    const existing = new Set((await q.all(db, `SELECT lower(email) AS e FROM students`)).map((x) => x.e));
    let created = 0, updated = 0;
    const stmts = valid.map((v) => {
      if (existing.has(v.email)) updated++;
      else created++;
      existing.add(v.email);
      return q.stmt(
        db,
        `INSERT INTO students(email, full_name, class_id, active) VALUES(?,?,?,1)
         ON CONFLICT(email) DO UPDATE SET full_name = excluded.full_name, class_id = excluded.class_id, active = 1`,
        v.email, v.name, classes.get(v.cls),
      );
    });
    for (let i = 0; i < stmts.length; i += 100) await db.batch(stmts.slice(i, i + 100));
    return json({ created, updated, classes_created: classesCreated, errors });
  }],
  ['POST', '/api/teacher/students', async (req, env) => {
    const b = await readJson(req);
    const email = str(b.email, 200).toLowerCase();
    const name = str(b.full_name, 120);
    const classId = toInt(b.class_id, 'lớp');
    if (!name || !EMAIL_RE.test(email)) fail(400, 'Hãy nhập họ tên và Gmail hợp lệ');
    const dup = await q.first(env.DB, `SELECT id FROM students WHERE email = ?`, email);
    if (dup) fail(409, 'Gmail này đã có trong danh sách');
    const r = await q.run(env.DB, `INSERT INTO students(email, full_name, class_id) VALUES(?,?,?)`, email, name, classId);
    return json({ id: r.meta.last_row_id });
  }],
  ['PUT', '/api/teacher/students/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const b = await readJson(req);
    const email = str(b.email, 200).toLowerCase();
    const name = str(b.full_name, 120);
    if (!name || !EMAIL_RE.test(email)) fail(400, 'Hãy nhập họ tên và Gmail hợp lệ');
    const dup = await q.first(env.DB, `SELECT id FROM students WHERE email = ? AND id != ?`, email, id);
    if (dup) fail(409, 'Gmail này đã thuộc học sinh khác');
    await q.run(
      env.DB,
      `UPDATE students SET email=?, full_name=?, class_id=?, active=? WHERE id=?`,
      email, name, toInt(b.class_id, 'lớp'), b.active === false || b.active === 0 ? 0 : 1, id,
    );
    if (b.active === false || b.active === 0) await q.run(env.DB, `DELETE FROM sessions WHERE student_id = ?`, id);
    return json({ ok: true });
  }],
  ['DELETE', '/api/teacher/students/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const used = await q.first(env.DB, `SELECT COUNT(*) AS n FROM attempts WHERE student_id = ?`, id);
    await q.run(env.DB, `DELETE FROM sessions WHERE student_id = ?`, id);
    if (used.n) {
      await q.run(env.DB, `UPDATE students SET active = 0 WHERE id = ?`, id);
      return json({ ok: true, deactivated: true });
    }
    await q.run(env.DB, `DELETE FROM students WHERE id = ?`, id);
    return json({ ok: true, deleted: true });
  }],
  ['GET', '/api/teacher/students/:id/history', async (req, env, p) => {
    const id = toInt(p.id);
    const st = await q.first(
      env.DB,
      `SELECT s.id, s.email, s.full_name, s.active, s.last_login_at, c.name AS class_name, c.id AS class_id
       FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ?`,
      id,
    );
    if (!st) fail(404, 'Không tìm thấy học sinh');
    const attempts = await q.all(
      env.DB,
      `SELECT t.id, t.attempt_no, t.status, t.total_score, t.started_at, t.submitted_at,
         e.title, e.lesson, s.name AS subject_name, s.color, s.icon, a.id AS assignment_id
       FROM attempts t JOIN assignments a ON a.id = t.assignment_id JOIN exercises e ON e.id = a.exercise_id
       JOIN subjects s ON s.id = e.subject_id WHERE t.student_id = ? ORDER BY t.started_at`,
      id,
    );
    return json({ student: st, attempts });
  }],

  // ---------- Bài tập ----------
  ['GET', '/api/teacher/exercises', async (req, env) => {
    const rows = await q.all(
      env.DB,
      `SELECT e.*, s.name AS subject_name, s.color, s.icon,
         (SELECT COUNT(*) FROM questions x WHERE x.exercise_id = e.id) AS question_count,
         (SELECT COUNT(*) FROM assignments a WHERE a.exercise_id = e.id) AS assignment_count
       FROM exercises e JOIN subjects s ON s.id = e.subject_id ORDER BY e.updated_at DESC, e.id DESC`,
    );
    return json({ exercises: rows });
  }],
  ['GET', '/api/teacher/exercises/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const e = await q.first(
      env.DB,
      `SELECT e.*, s.name AS subject_name, s.color, s.icon FROM exercises e JOIN subjects s ON s.id = e.subject_id WHERE e.id = ?`,
      id,
    );
    if (!e) fail(404, 'Không tìm thấy bài tập');
    const questions = await loadQuestions(env.DB, id);
    const used = await q.all(env.DB, `SELECT DISTINCT question_id FROM attempt_answers WHERE question_id IN (SELECT id FROM questions WHERE exercise_id = ?)`, id);
    const usedSet = new Set(used.map((u) => u.question_id));
    const assignments = await q.all(
      env.DB,
      `SELECT a.*, c.name AS class_name,
         (SELECT COUNT(DISTINCT t.student_id) FROM attempts t WHERE t.assignment_id = a.id AND t.status != 'in_progress') AS submitted,
         (SELECT COUNT(*) FROM students s WHERE s.class_id = a.class_id AND s.active = 1) AS student_count
       FROM assignments a JOIN classes c ON c.id = a.class_id WHERE a.exercise_id = ? ORDER BY c.name`,
      id,
    );
    return json({
      exercise: e,
      questions: questions.map((x) => ({ ...x, answered: usedSet.has(x.id) })),
      assignments: assignments.map((a) => ({ ...a, window: windowStatus(a) })),
    });
  }],
  ['POST', '/api/teacher/exercises', async (req, env) => {
    const db = env.DB;
    const b = await readJson(req);
    const title = str(b.title, 200);
    if (!title) fail(400, 'Hãy nhập tên bài tập');
    const subjectId = b.subject_id ? toInt(b.subject_id, 'môn học') : await upsertSubjectByName(db, b.subject_name);
    const subject = await q.first(db, `SELECT id FROM subjects WHERE id = ?`, subjectId);
    if (!subject) fail(400, 'Môn học không tồn tại');
    const questions = (Array.isArray(b.questions) ? b.questions : []).map((x, i) => vq(x, `Câu ${i + 1}`));
    if (questions.length > 200) fail(400, 'Tối đa 200 câu mỗi bài');
    const t = now();
    const r = await q.run(
      db,
      `INSERT INTO exercises(subject_id, title, lesson, grade, description, created_at, updated_at) VALUES(?,?,?,?,?,?,?)`,
      subjectId, title, str(b.lesson, 200) || null, optInt(b.grade), str(b.description, 2000) || null, t, t,
    );
    const id = r.meta.last_row_id;
    const stmts = questions.map((x, i) => questionInsert(db, id, i + 1, x));
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
    return json({ id, question_count: questions.length });
  }],
  ['PUT', '/api/teacher/exercises/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const b = await readJson(req);
    const title = str(b.title, 200);
    if (!title) fail(400, 'Hãy nhập tên bài tập');
    const r = await q.run(
      env.DB,
      `UPDATE exercises SET subject_id=?, title=?, lesson=?, grade=?, description=?, updated_at=? WHERE id=?`,
      toInt(b.subject_id, 'môn học'), title, str(b.lesson, 200) || null, optInt(b.grade), str(b.description, 2000) || null, now(), id,
    );
    if (!r.meta.changes) fail(404, 'Không tìm thấy bài tập');
    return json({ ok: true });
  }],
  ['DELETE', '/api/teacher/exercises/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const used = await q.first(env.DB, `SELECT COUNT(*) AS n FROM assignments WHERE exercise_id = ?`, id);
    if (used.n) fail(409, 'Bài tập đã được giao cho lớp. Hãy xóa các lượt giao bài trước.');
    await env.DB.batch([
      q.stmt(env.DB, `DELETE FROM questions WHERE exercise_id = ?`, id),
      q.stmt(env.DB, `DELETE FROM exercises WHERE id = ?`, id),
    ]);
    return json({ ok: true });
  }],
  ['POST', '/api/teacher/exercises/:id/copy', async (req, env, p) => {
    const db = env.DB;
    const id = toInt(p.id);
    const e = await q.first(db, `SELECT * FROM exercises WHERE id = ?`, id);
    if (!e) fail(404, 'Không tìm thấy bài tập');
    const t = now();
    const r = await q.run(
      db,
      `INSERT INTO exercises(subject_id, title, lesson, grade, description, created_at, updated_at) VALUES(?,?,?,?,?,?,?)`,
      e.subject_id, `${e.title} (bản sao)`, e.lesson, e.grade, e.description, t, t,
    );
    const nid = r.meta.last_row_id;
    await q.run(
      db,
      `INSERT INTO questions(exercise_id, position, type, content, options_json, answer_json, explanation, image_key)
       SELECT ?, position, type, content, options_json, answer_json, explanation, image_key FROM questions WHERE exercise_id = ?`,
      nid, id,
    );
    return json({ id: nid });
  }],
  ['POST', '/api/teacher/exercises/:id/questions', async (req, env, p) => {
    const id = toInt(p.id);
    const e = await q.first(env.DB, `SELECT id FROM exercises WHERE id = ?`, id);
    if (!e) fail(404, 'Không tìm thấy bài tập');
    const x = vq(await readJson(req), 'Câu hỏi');
    const pos = (await q.first(env.DB, `SELECT COALESCE(MAX(position), 0) + 1 AS p FROM questions WHERE exercise_id = ?`, id)).p;
    const r = await questionInsert(env.DB, id, pos, x).run();
    await q.run(env.DB, `UPDATE exercises SET updated_at = ? WHERE id = ?`, now(), id);
    return json({ id: r.meta.last_row_id });
  }],
  ['PUT', '/api/teacher/questions/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const x = vq(await readJson(req), 'Câu hỏi');
    const old = await q.first(env.DB, `SELECT * FROM questions WHERE id = ?`, id);
    if (!old) fail(404, 'Không tìm thấy câu hỏi');
    await q.run(
      env.DB,
      `UPDATE questions SET type=?, content=?, options_json=?, answer_json=?, explanation=?, image_key=? WHERE id=?`,
      x.type, x.content, x.options ? JSON.stringify(x.options) : null, JSON.stringify(x.answer), x.explanation, x.image_key, id,
    );
    await q.run(env.DB, `UPDATE exercises SET updated_at = ? WHERE id = ?`, now(), old.exercise_id);
    return json({ ok: true, note: 'Bài đã nộp trước đây giữ nguyên điểm cũ.' });
  }],
  ['DELETE', '/api/teacher/questions/:id', async (req, env, p) => {
    const id = toInt(p.id);
    const used = await q.first(env.DB, `SELECT COUNT(*) AS n FROM attempt_answers WHERE question_id = ?`, id);
    if (used.n) fail(409, 'Câu này đã có học sinh làm nên không xóa được. Cô có thể sửa nội dung, hoặc nhân bản bài tập rồi sửa bản mới.');
    await q.run(env.DB, `DELETE FROM questions WHERE id = ?`, id);
    return json({ ok: true });
  }],
  ['PUT', '/api/teacher/exercises/:id/order', async (req, env, p) => {
    const id = toInt(p.id);
    const b = await readJson(req);
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number);
    await env.DB.batch(ids.map((qid, i) => q.stmt(env.DB, `UPDATE questions SET position = ? WHERE id = ? AND exercise_id = ?`, i + 1, qid, id)));
    return json({ ok: true });
  }],

  // ---------- Giao bài ----------
  ['GET', '/api/teacher/assignments', async (req, env) => {
    const rows = await q.all(
      env.DB,
      `SELECT a.*, e.title, e.lesson, c.name AS class_name, s.name AS subject_name, s.color, s.icon,
         (SELECT COUNT(DISTINCT t.student_id) FROM attempts t WHERE t.assignment_id = a.id AND t.status != 'in_progress') AS submitted,
         (SELECT COUNT(*) FROM attempts t WHERE t.assignment_id = a.id AND t.status = 'pending_essay') AS pending_essays,
         (SELECT COUNT(*) FROM students st WHERE st.class_id = a.class_id AND st.active = 1) AS student_count
       FROM assignments a JOIN exercises e ON e.id = a.exercise_id JOIN classes c ON c.id = a.class_id
       JOIN subjects s ON s.id = e.subject_id ORDER BY a.created_at DESC, a.id DESC`,
    );
    return json({ assignments: rows.map((a) => ({ ...a, window: windowStatus(a) })) });
  }],
  ['POST', '/api/teacher/assignments', async (req, env) => {
    const db = env.DB;
    const b = await readJson(req);
    const exerciseId = toInt(b.exercise_id, 'bài tập');
    const qc = await q.first(db, `SELECT COUNT(*) AS n FROM questions WHERE exercise_id = ?`, exerciseId);
    if (!qc.n) fail(400, 'Bài tập chưa có câu hỏi nào');
    const classIds = (Array.isArray(b.class_ids) ? b.class_ids : []).map((x) => toInt(x, 'lớp'));
    if (!classIds.length) fail(400, 'Hãy chọn ít nhất một lớp');
    const s = assignmentSettings(b);
    const created = [], skipped = [];
    for (const cid of classIds) {
      const exists = await q.first(db, `SELECT id FROM assignments WHERE exercise_id = ? AND class_id = ?`, exerciseId, cid);
      if (exists) {
        skipped.push(cid);
        continue;
      }
      const r = await q.run(
        db,
        `INSERT INTO assignments(exercise_id, class_id, open_at, close_at, max_attempts, shuffle_questions, shuffle_options, score_policy, created_at)
         VALUES(?,?,?,?,?,?,?,?,?)`,
        exerciseId, cid, s.open_at, s.close_at, s.max_attempts, s.shuffle_questions, s.shuffle_options, s.score_policy, now(),
      );
      created.push(r.meta.last_row_id);
    }
    return json({ created, skipped });
  }],
  ['PUT', '/api/teacher/assignments/:id', async (req, env, p) => {
    const id = toInt(p.id);
    await getAssignment(env.DB, id);
    const s = assignmentSettings(await readJson(req));
    await q.run(
      env.DB,
      `UPDATE assignments SET open_at=?, close_at=?, max_attempts=?, shuffle_questions=?, shuffle_options=?, score_policy=? WHERE id=?`,
      s.open_at, s.close_at, s.max_attempts, s.shuffle_questions, s.shuffle_options, s.score_policy, id,
    );
    return json({ ok: true });
  }],
  ['DELETE', '/api/teacher/assignments/:id', async (req, env, p) => {
    const id = toInt(p.id);
    await env.DB.batch([
      q.stmt(env.DB, `DELETE FROM attempt_answers WHERE attempt_id IN (SELECT id FROM attempts WHERE assignment_id = ?)`, id),
      q.stmt(env.DB, `DELETE FROM attempts WHERE assignment_id = ?`, id),
      q.stmt(env.DB, `DELETE FROM assignments WHERE id = ?`, id),
    ]);
    return json({ ok: true });
  }],
  ['GET', '/api/teacher/assignments/:id/gradebook', async (req, env, p) => {
    const db = env.DB;
    const a = await getAssignment(db, toInt(p.id));
    await finalizeExpired(db, a);
    const students = await q.all(db, `SELECT id, full_name, email FROM students WHERE class_id = ? AND active = 1 ORDER BY full_name`, a.class_id);
    const attempts = await q.all(
      db,
      `SELECT id, student_id, attempt_no, status, total_score, submitted_at, started_at FROM attempts WHERE assignment_id = ?`,
      a.id,
    );
    const rows = students.map((s) => {
      const mine = attempts.filter((t) => t.student_id === s.id);
      const pick = pickScore(mine, a.score_policy);
      return {
        student_id: s.id, full_name: s.full_name, email: s.email,
        attempts: mine.filter((t) => t.status !== 'in_progress').length,
        in_progress: mine.some((t) => t.status === 'in_progress'),
        score: pick ? pick.total_score : null,
        score_status: pick ? pick.status : null,
        attempt_id: pick ? pick.id : null,
        submitted_at: pick ? pick.submitted_at : null,
        all_attempts: mine.filter((t) => t.status !== 'in_progress').sort((x, y) => x.attempt_no - y.attempt_no),
      };
    });
    const done = rows.filter((r) => r.score !== null);
    const avg = done.length ? round2(done.reduce((s, r) => s + r.score, 0) / done.length) : null;
    return json({ assignment: { ...a, window: windowStatus(a) }, rows, summary: { total: rows.length, submitted: done.length, average: avg } });
  }],
  ['GET', '/api/teacher/assignments/:id/analysis', async (req, env, p) => {
    const db = env.DB;
    const a = await getAssignment(db, toInt(p.id));
    const questions = await loadQuestions(db, a.exercise_id);
    const answers = await q.all(
      db,
      `SELECT aa.* FROM attempt_answers aa JOIN attempts t ON t.id = aa.attempt_id WHERE t.assignment_id = ?`,
      a.id,
    );
    const out = questions.map((x, idx) => {
      const rows = answers.filter((r) => r.question_id === x.id);
      const graded = rows.filter((r) => r.points !== null && r.points !== undefined);
      const rate = graded.length ? graded.reduce((s, r) => s + (r.max_points ? r.points / r.max_points : 0), 0) / graded.length : null;
      const item = {
        id: x.id, number: idx + 1, type: x.type, content: x.content, options: x.options, answer: x.answer,
        responses: rows.length,
        correct_count: rows.filter((r) => r.is_correct === 1).length,
        rate: rate === null ? null : round2(rate * 100),
      };
      if (x.type === 'mcq') {
        const dist = x.options.map(() => 0);
        let blank = 0;
        for (const r of rows) {
          const v = parseJson(r.response_json);
          if (Number.isInteger(v) && v >= 0 && v < dist.length) dist[v]++;
          else blank++;
        }
        item.distribution = dist;
        item.blank = blank;
      } else if (x.type === 'true_false') {
        item.statement_rates = [0, 1, 2, 3].map((i) => {
          if (!rows.length) return null;
          const ok = rows.filter((r) => {
            const v = parseJson(r.response_json);
            return Array.isArray(v) && v[i] === x.answer[i];
          }).length;
          return round2((ok / rows.length) * 100);
        });
      } else if (x.type === 'short') {
        const counts = {};
        for (const r of rows) {
          const v = parseJson(r.response_json);
          const k = v === null || v === undefined || v === '' ? '(bỏ trống)' : String(v).trim();
          counts[k] = (counts[k] || 0) + 1;
        }
        item.top_answers = Object.entries(counts).sort((m, n) => n[1] - m[1]).slice(0, 6);
      }
      return item;
    });
    return json({ assignment: a, questions: out });
  }],

  // ---------- Bài làm & chấm tự luận ----------
  ['GET', '/api/teacher/attempts/:id', async (req, env, p) => {
    const db = env.DB;
    const t = await q.first(db, `SELECT * FROM attempts WHERE id = ?`, toInt(p.id));
    if (!t) fail(404, 'Không tìm thấy bài làm');
    const a = await getAssignment(db, t.assignment_id);
    const st = await q.first(db, `SELECT id, full_name, email FROM students WHERE id = ?`, t.student_id);
    const questions = await loadQuestions(db, a.exercise_id);
    const order = parseJson(t.order_json, { q: [], o: {} });
    let items;
    if (t.status === 'in_progress') {
      const draft = parseJson(t.draft_json, {});
      items = resultQuestions(questions, order, Object.entries(draft).map(([k, v]) => ({ question_id: Number(k), response_json: JSON.stringify(v) })));
    } else {
      items = resultQuestions(questions, order, await q.all(db, `SELECT * FROM attempt_answers WHERE attempt_id = ?`, t.id));
    }
    return json({
      id: t.id, attempt_no: t.attempt_no, status: t.status, started_at: t.started_at, submitted_at: t.submitted_at,
      auto_score: t.auto_score, essay_score: t.essay_score, total_score: t.total_score,
      student: st,
      assignment: { id: a.id, title: a.title, lesson: a.lesson, class_name: a.class_name, subject: { name: a.subject_name, color: a.color, icon: a.icon } },
      questions: items,
    });
  }],
  ['PUT', '/api/teacher/attempts/:id/essay', async (req, env, p) => {
    const db = env.DB;
    const id = toInt(p.id);
    const t = await q.first(db, `SELECT * FROM attempts WHERE id = ?`, id);
    if (!t) fail(404, 'Không tìm thấy bài làm');
    if (t.status === 'in_progress') fail(409, 'Học sinh chưa nộp bài này');
    const b = await readJson(req);
    const grades = b.grades && typeof b.grades === 'object' ? b.grades : {};
    const rows = await q.all(
      db,
      `SELECT aa.question_id, aa.max_points, q.type FROM attempt_answers aa JOIN questions q ON q.id = aa.question_id WHERE aa.attempt_id = ?`,
      id,
    );
    const stmts = [];
    for (const [qid, g] of Object.entries(grades)) {
      const r = rows.find((x) => x.question_id === Number(qid));
      if (!r) continue;
      const comment = str(g && g.comment, 2000) || null;
      if (r.type === 'essay') {
        let pts = g && g.points !== '' && g.points !== null && g.points !== undefined ? Number(String(g.points).replace(',', '.')) : null;
        if (pts !== null && (!Number.isFinite(pts) || pts < 0 || pts > r.max_points + 1e-9)) {
          fail(400, `Điểm câu tự luận phải từ 0 đến ${round2(r.max_points)}`);
        }
        stmts.push(q.stmt(db, `UPDATE attempt_answers SET points=?, is_correct=?, teacher_comment=? WHERE attempt_id=? AND question_id=?`,
          pts === null ? null : round2(pts), pts === null ? null : (pts >= r.max_points - 1e-9 ? 1 : 0), comment, id, r.question_id));
      } else {
        stmts.push(q.stmt(db, `UPDATE attempt_answers SET teacher_comment=? WHERE attempt_id=? AND question_id=?`, comment, id, r.question_id));
      }
    }
    if (stmts.length) await db.batch(stmts);
    const res = await recomputeEssay(db, id);
    return json({ ok: true, ...res });
  }],
  ['GET', '/api/teacher/essays/pending', async (req, env) => {
    const rows = await q.all(
      env.DB,
      `SELECT t.id, t.attempt_no, t.submitted_at, t.auto_score, st.full_name, c.name AS class_name, e.title, s.icon, s.color
       FROM attempts t JOIN students st ON st.id = t.student_id JOIN classes c ON c.id = st.class_id
       JOIN assignments a ON a.id = t.assignment_id JOIN exercises e ON e.id = a.exercise_id JOIN subjects s ON s.id = e.subject_id
       WHERE t.status = 'pending_essay' ORDER BY t.submitted_at`,
    );
    return json({ attempts: rows });
  }],
];
