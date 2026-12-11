import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, Client, setupFakeGoogle, googleToken } from './helpers.js';

before(setupFakeGoogle);

const QUESTIONS = [
  { type: 'mcq', content: 'Thủ đô của Việt Nam là?', options: ['Huế', 'Hà Nội', 'Đà Nẵng', 'TP.HCM'], answer: 1, explanation: 'Hà Nội là thủ đô.' },
  { type: 'true_false', content: 'Về khí hậu Việt Nam:', options: ['Nhiệt đới gió mùa', 'Ôn đới', 'Có mùa đông lạnh ở miền Bắc', 'Mưa nhiều'], answer: [true, false, true, true] },
  { type: 'short', content: 'Diện tích phần đất liền (nghìn km²)?', answer: { accepted: ['331', '331,2'] } },
  { type: 'essay', content: 'Trình bày đặc điểm khí hậu nước ta.', answer: { guide: 'Nêu 3 ý' } },
];

async function setup() {
  const env = makeEnv();
  const teacher = new Client(env);
  assert.equal((await teacher.login('co.hoa@gmail.com')).status, 200);
  const roster = await teacher.post('/api/teacher/roster/import', {
    rows: [
      { class_name: '8/6', full_name: 'Nguyễn Văn An', email: 'an@gmail.com' },
      { class_name: '8/6', full_name: 'Trần Thị Bình', email: 'BINH@gmail.com' },
      { class_name: '9/1', full_name: 'Lê Cường', email: 'cuong@gmail.com' },
      { class_name: '9/1', full_name: '', email: 'thieu-ten@gmail.com' },
    ],
  });
  assert.equal(roster.status, 200);
  assert.equal(roster.data.created, 3);
  assert.equal(roster.data.classes_created, 2);
  assert.equal(roster.data.errors.length, 1);
  const subjects = (await teacher.get('/api/teacher/subjects')).data.subjects;
  const dia = subjects.find((s) => s.name === 'Địa lí');
  const ex = await teacher.post('/api/teacher/exercises', { subject_id: dia.id, title: 'Khí hậu Việt Nam', lesson: 'Bài 5', grade: 8, questions: QUESTIONS });
  assert.equal(ex.status, 200, JSON.stringify(ex.data));
  const classes = (await teacher.get('/api/teacher/classes')).data.classes;
  const c86 = classes.find((c) => c.name === '8/6');
  const c91 = classes.find((c) => c.name === '9/1');
  return { env, teacher, exId: ex.data.id, c86, c91 };
}

test('đăng nhập: chữ ký sai, sai aud, hết hạn, email lạ đều bị từ chối', async () => {
  const { env } = await setup();
  const c = new Client(env);
  const other = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
  assert.equal((await c.post('/api/auth/google', { credential: await googleToken('an@gmail.com', {}, other.privateKey) })).status, 401);
  assert.equal((await c.post('/api/auth/google', { credential: await googleToken('an@gmail.com', { aud: 'khac' }) })).status, 401);
  assert.equal((await c.post('/api/auth/google', { credential: await googleToken('an@gmail.com', { exp: 1000 }) })).status, 401);
  assert.equal((await c.post('/api/auth/google', { credential: await googleToken('an@gmail.com', { email_verified: false }) })).status, 401);
  const stranger = await c.login('nguoi.la@gmail.com');
  assert.equal(stranger.status, 403);
  assert.match(stranger.data.error, /chưa có trong danh sách lớp/);
  assert.equal((await c.get('/api/me')).status, 401);
  // Gmail hoa/thường vẫn khớp
  const b = new Client(env);
  assert.equal((await b.login('binh@gmail.com')).status, 200);
  const me = (await b.get('/api/me')).data;
  assert.equal(me.role, 'student');
  assert.equal(me.student.class_name, '8/6');
});

test('phân quyền: HS không gọi được API giáo viên, thiếu header CSRF bị chặn', async () => {
  const { env } = await setup();
  const s = new Client(env);
  await s.login('an@gmail.com');
  assert.equal((await s.get('/api/teacher/exercises')).status, 403);
  assert.equal((await s.post('/api/teacher/subjects', { name: 'Hack' })).status, 403);
  const t = new Client(env);
  await t.login('co.hoa@gmail.com');
  assert.equal((await t.get('/api/student/assignments')).status, 403);
  const noCsrf = await t.call('POST', '/api/teacher/subjects', { name: 'X' }, { 'x-requested-with': '' });
  assert.equal(noCsrf.status, 403);
});

test('luồng làm bài đầy đủ: trộn đề, không lộ đáp án, chấm, giới hạn lượt, tự luận', async () => {
  const { env, teacher, exId, c86, c91 } = await setup();
  const as = await teacher.post('/api/teacher/assignments', {
    exercise_id: exId, class_ids: [c86.id], max_attempts: 2, shuffle_questions: true, shuffle_options: true,
  });
  assert.equal(as.status, 200);
  const assignmentId = as.data.created[0];

  // HS lớp 9/1 không thấy và không mở được bài của 8/6
  const cuong = new Client(env);
  await cuong.login('cuong@gmail.com');
  assert.equal((await cuong.get('/api/student/assignments')).data.assignments.length, 0);
  assert.equal((await cuong.post(`/api/student/assignments/${assignmentId}/start`)).status, 404);

  const an = new Client(env);
  await an.login('an@gmail.com');
  const list = (await an.get('/api/student/assignments')).data.assignments;
  assert.equal(list.length, 1);
  assert.equal(list[0].attempts_left, 2);
  const st = await an.post(`/api/student/assignments/${assignmentId}/start`);
  assert.equal(st.status, 200);
  const attemptId = st.data.attempt_id;
  // bắt đầu lại -> trả về lượt đang làm
  assert.equal((await an.post(`/api/student/assignments/${assignmentId}/start`)).data.attempt_id, attemptId);

  const paper = (await an.get(`/api/student/attempts/${attemptId}`)).data;
  assert.equal(paper.status, 'in_progress');
  const raw = JSON.stringify(paper.questions);
  assert.ok(!raw.includes('"answer"'), 'đề không được chứa đáp án');
  assert.ok(!raw.includes('Hà Nội là thủ đô'), 'đề không được chứa giải thích');
  assert.ok(!raw.includes('Nêu 3 ý'));

  // HS khác không xem được bài của An
  const binh = new Client(env);
  await binh.login('binh@gmail.com');
  assert.equal((await binh.get(`/api/student/attempts/${attemptId}`)).status, 404);
  assert.equal((await binh.post(`/api/student/attempts/${attemptId}/submit`, { responses: {} })).status, 404);

  const byType = Object.fromEntries(paper.questions.map((x) => [x.type, x]));
  const responses = {
    [byType.mcq.id]: 1, // Hà Nội (chỉ số gốc)
    [byType.true_false.id]: [true, false, false, true], // 3/4
    [byType.short.id]: '331,2',
    [byType.essay.id]: 'Nhiệt đới ẩm gió mùa...',
  };
  const save = await an.put(`/api/student/attempts/${attemptId}/answers`, { responses });
  assert.equal(save.status, 200);
  const sub = await an.post(`/api/student/attempts/${attemptId}/submit`, { responses });
  assert.equal(sub.status, 200);
  assert.equal(sub.data.status, 'pending_essay');
  // 4 câu => 2,5 đ/câu: 2,5 + 1,875 + 2,5 = 6,875 -> 6,88
  assert.equal(sub.data.auto_score, 6.88);
  assert.equal((await an.post(`/api/student/attempts/${attemptId}/submit`, { responses })).status, 409);

  const result = (await an.get(`/api/student/attempts/${attemptId}`)).data;
  assert.equal(result.status, 'pending_essay');
  const mcq = result.questions.find((x) => x.type === 'mcq');
  assert.equal(mcq.answer, 1);
  assert.equal(mcq.explanation, 'Hà Nội là thủ đô.');
  assert.equal(result.can_retry, true);

  // Lượt 2 rồi hết lượt
  const st2 = await an.post(`/api/student/assignments/${assignmentId}/start`);
  await an.post(`/api/student/attempts/${st2.data.attempt_id}/submit`, { responses: {} });
  const st3 = await an.post(`/api/student/assignments/${assignmentId}/start`);
  assert.equal(st3.status, 403);
  assert.match(st3.data.error, /hết số lượt/);

  // GV chấm tự luận
  const pending = (await teacher.get('/api/teacher/essays/pending')).data.attempts;
  assert.equal(pending.length, 2);
  const essayQ = result.questions.find((x) => x.type === 'essay');
  const bad = await teacher.put(`/api/teacher/attempts/${attemptId}/essay`, { grades: { [essayQ.id]: { points: 3 } } });
  assert.equal(bad.status, 400);
  const ok = await teacher.put(`/api/teacher/attempts/${attemptId}/essay`, { grades: { [essayQ.id]: { points: '2', comment: 'Khá tốt' } } });
  assert.equal(ok.data.status, 'graded');
  assert.equal(ok.data.total_score, 8.88);

  const gb = (await teacher.get(`/api/teacher/assignments/${assignmentId}/gradebook`)).data;
  const anRow = gb.rows.find((r) => r.full_name === 'Nguyễn Văn An');
  assert.equal(anRow.score, 8.88); // điểm cao nhất
  assert.equal(anRow.attempts, 2);
  assert.equal(gb.summary.submitted, 1);
  assert.equal(gb.summary.total, 2);

  const an2 = (await teacher.get(`/api/teacher/assignments/${assignmentId}/analysis`)).data;
  const mcqA = an2.questions.find((x) => x.type === 'mcq');
  assert.equal(mcqA.distribution[1], 1);
  assert.equal(mcqA.blank, 1);

  const hist = (await teacher.get(`/api/teacher/students/${anRow.student_id}/history`)).data;
  assert.equal(hist.attempts.length, 2);
  // Câu đã có người làm thì không xóa được
  assert.equal((await teacher.del(`/api/teacher/questions/${mcq.id}`)).status, 409);
  // Bài đã giao thì không xóa được bài tập
  assert.equal((await teacher.del(`/api/teacher/exercises/${exId}`)).status, 409);
  void c91;
});

test('hạn nộp: chưa mở, đã đóng, tự nộp bản nháp khi quá hạn', async () => {
  const { env, teacher, exId, c86, c91 } = await setup();
  const future = await teacher.post('/api/teacher/assignments', { exercise_id: exId, class_ids: [c91.id], open_at: Date.now() + 86400000 });
  const cuong = new Client(env);
  await cuong.login('cuong@gmail.com');
  const r1 = await cuong.post(`/api/student/assignments/${future.data.created[0]}/start`);
  assert.equal(r1.status, 403);
  assert.match(r1.data.error, /chưa đến giờ/);

  const as = await teacher.post('/api/teacher/assignments', { exercise_id: exId, class_ids: [c86.id], max_attempts: 0 });
  const id = as.data.created[0];
  const an = new Client(env);
  await an.login('an@gmail.com');
  const st = await an.post(`/api/student/assignments/${id}/start`);
  const paper = (await an.get(`/api/student/attempts/${st.data.attempt_id}`)).data;
  const mcq = paper.questions.find((x) => x.type === 'mcq');
  await an.put(`/api/student/attempts/${st.data.attempt_id}/answers`, { responses: { [mcq.id]: 1 } });
  // cô đóng bài (giờ đóng đã qua)
  await teacher.put(`/api/teacher/assignments/${id}`, { open_at: Date.now() - 7200000, close_at: Date.now() - 1000, max_attempts: 0 });
  const late = await an.post(`/api/student/attempts/${st.data.attempt_id}/submit`, { responses: { [mcq.id]: 1, 999: 2 } });
  assert.equal(late.status, 200);
  assert.equal(late.data.auto_score, 2.5); // chỉ chấm bản nháp đã lưu
  const r2 = await an.post(`/api/student/assignments/${id}/start`);
  assert.equal(r2.status, 403);
  assert.match(r2.data.error, /hết hạn/);
});

test('ảnh: tải lên, chỉ người đăng nhập mới xem được', async () => {
  const { env, teacher } = await setup();
  const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const up = await teacher.call('POST', '/api/teacher/media', png, { 'content-type': 'image/png' });
  assert.equal(up.status, 200);
  const key = up.data.key;
  const got = await teacher.get('/media/' + key);
  assert.equal(got.status, 200);
  assert.deepEqual([...got.data], [...png]);
  const anon = new Client(env);
  assert.equal((await anon.get('/media/' + key)).status, 401);
  const bad = await teacher.call('POST', '/api/teacher/media', png, { 'content-type': 'text/html' });
  assert.equal(bad.status, 400);
});

test('môn học tùy biến và xóa an toàn', async () => {
  const { teacher } = await setup();
  const r = await teacher.post('/api/teacher/subjects', { name: 'Lịch sử', color: '#ef4444', icon: '🏛️' });
  assert.equal(r.status, 200);
  assert.equal((await teacher.post('/api/teacher/subjects', { name: 'lịch sử' })).status, 409);
  assert.equal((await teacher.del('/api/teacher/subjects/' + r.data.id)).status, 200);
  const dia = (await teacher.get('/api/teacher/subjects')).data.subjects.find((s) => s.name === 'Địa lí');
  assert.equal((await teacher.del('/api/teacher/subjects/' + dia.id)).status, 409);
  // nhập đề với môn mới theo tên -> tự tạo môn
  const ex = await teacher.post('/api/teacher/exercises', { subject_name: 'Sinh học', title: 'Tế bào', questions: [QUESTIONS[0]] });
  assert.equal(ex.status, 200);
  assert.ok((await teacher.get('/api/teacher/subjects')).data.subjects.some((s) => s.name === 'Sinh học'));
  // câu hỏi sai báo đúng số câu
  const bad = await teacher.post('/api/teacher/exercises', { subject_name: 'Toán', title: 'X', questions: [QUESTIONS[0], { type: 'mcq', content: 'y', options: ['a'], answer: 0 }] });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /Câu 2/);
});
