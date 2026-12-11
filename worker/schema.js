// Cấu trúc cơ sở dữ liệu D1. Worker tự tạo bảng ở lần chạy đầu tiên,
// nên cô không cần chạy lệnh migration bằng tay.
export const SCHEMA_VERSION = 1;

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)`,
  `CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
    grade INTEGER, school_year TEXT)`,
  `CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL, class_id INTEGER NOT NULL REFERENCES classes(id),
    google_sub TEXT, avatar_url TEXT, active INTEGER NOT NULL DEFAULT 1,
    last_login_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, role TEXT NOT NULL,
    student_id INTEGER, name TEXT, picture TEXT,
    created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS subjects (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#3b82f6', icon TEXT NOT NULL DEFAULT '📘',
    sort_order INTEGER NOT NULL DEFAULT 0)`,
  `CREATE TABLE IF NOT EXISTS exercises (
    id INTEGER PRIMARY KEY, subject_id INTEGER NOT NULL REFERENCES subjects(id),
    title TEXT NOT NULL, lesson TEXT, grade INTEGER, description TEXT,
    created_at INTEGER, updated_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY,
    exercise_id INTEGER NOT NULL REFERENCES exercises(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('mcq','true_false','short','essay')),
    content TEXT NOT NULL, options_json TEXT, answer_json TEXT,
    explanation TEXT, image_key TEXT)`,
  `CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY, exercise_id INTEGER NOT NULL REFERENCES exercises(id),
    class_id INTEGER NOT NULL REFERENCES classes(id),
    open_at INTEGER, close_at INTEGER,
    max_attempts INTEGER NOT NULL DEFAULT 1,
    shuffle_questions INTEGER NOT NULL DEFAULT 1, shuffle_options INTEGER NOT NULL DEFAULT 1,
    score_policy TEXT NOT NULL DEFAULT 'highest' CHECK (score_policy IN ('highest','latest')),
    created_at INTEGER,
    UNIQUE (exercise_id, class_id))`,
  `CREATE TABLE IF NOT EXISTS attempts (
    id INTEGER PRIMARY KEY, assignment_id INTEGER NOT NULL REFERENCES assignments(id),
    student_id INTEGER NOT NULL REFERENCES students(id),
    attempt_no INTEGER NOT NULL, order_json TEXT NOT NULL, draft_json TEXT,
    started_at INTEGER NOT NULL, saved_at INTEGER, submitted_at INTEGER,
    auto_score REAL, essay_score REAL, total_score REAL,
    status TEXT NOT NULL DEFAULT 'in_progress'
      CHECK (status IN ('in_progress','submitted','pending_essay','graded')))`,
  `CREATE TABLE IF NOT EXISTS attempt_answers (
    attempt_id INTEGER NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
    question_id INTEGER NOT NULL REFERENCES questions(id),
    response_json TEXT, is_correct INTEGER, points REAL, max_points REAL,
    teacher_comment TEXT,
    PRIMARY KEY (attempt_id, question_id))`,
  `CREATE TABLE IF NOT EXISTS media (
    key TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL,
    size INTEGER, created_at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id)`,
  `CREATE INDEX IF NOT EXISTS idx_questions_ex ON questions(exercise_id, position)`,
  `CREATE INDEX IF NOT EXISTS idx_assign_class ON assignments(class_id)`,
  `CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_id)`,
  `CREATE INDEX IF NOT EXISTS idx_attempts_assignment ON attempts(assignment_id)`,
  `CREATE INDEX IF NOT EXISTS idx_answers_question ON attempt_answers(question_id)`,
  `CREATE INDEX IF NOT EXISTS idx_sessions_exp ON sessions(expires_at)`,
];

let ready = false;

export async function ensureSchema(db) {
  if (ready) return;
  try {
    const row = await db.prepare(`SELECT value FROM meta WHERE key='schema_version'`).first();
    if (row && Number(row.value) >= SCHEMA_VERSION) {
      ready = true;
      return;
    }
  } catch {
    // bảng meta chưa có -> tạo mới
  }
  await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  await db
    .prepare(`INSERT INTO meta(key, value) VALUES('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value`)
    .bind(String(SCHEMA_VERSION))
    .run();
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM subjects`).first();
  if (!count || count.n === 0) {
    await db.batch(
      [
        ['Địa lí', '#10b981', '🌏', 1],
        ['Toán', '#3b82f6', '📐', 2],
        ['Vật lí', '#8b5cf6', '🔭', 3],
        ['Hóa học', '#f97316', '⚗️', 4],
      ].map((s) => db.prepare(`INSERT INTO subjects(name,color,icon,sort_order) VALUES(?,?,?,?)`).bind(...s)),
    );
  }
  ready = true;
}

// Dùng trong kiểm thử
export function _resetSchemaFlag() {
  ready = false;
}
