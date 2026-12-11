// Điểm vào của Cloudflare Worker: định tuyến API, phục vụ trang web tĩnh.
import { HttpError, json, readJson } from './util.js';
import { ensureSchema } from './schema.js';
import { login, currentUser, sessionCookie, clearCookie } from './auth.js';
import { teacherRoutes } from './teacher.js';
import { studentRoutes } from './student.js';
import { uploadMedia, serveMedia } from './media.js';
import { q } from './util.js';

function compile(routes, role) {
  return routes.map(([method, path, handler]) => {
    const keys = [];
    const re = new RegExp(
      '^' + path.replace(/:([a-z_]+)/g, (_, k) => {
        keys.push(k);
        return '([^/]+)';
      }) + '$',
    );
    return { method, re, keys, handler, role };
  });
}

const ROUTES = [
  ...compile(
    [
      ['GET', '/api/config', async (req, env) => json({ google_client_id: env.GOOGLE_CLIENT_ID || '', school: env.SCHOOL_NAME || 'THCS Phan Đình Phùng' })],
      ['POST', '/api/auth/google', async (req, env) => {
        const b = await readJson(req);
        const s = await login(env, b.credential);
        return json({ ok: true, role: s.role }, 200, { 'set-cookie': sessionCookie(s.id, req) });
      }],
    ],
    null,
  ),
  ...compile(
    [
      ['GET', '/api/me', async (req, env, p, user) => json({ role: user.role, email: user.email, name: user.name, picture: user.picture, student: user.student || null })],
      ['POST', '/api/auth/logout', async (req, env, p, user) => {
        await q.run(env.DB, `DELETE FROM sessions WHERE id = ?`, user.sid);
        return json({ ok: true }, 200, { 'set-cookie': clearCookie() });
      }],
      ['GET', '/media/:key', async (req, env, p) => serveMedia(p.key, env)],
    ],
    'any',
  ),
  ...compile([['POST', '/api/teacher/media', async (req, env) => uploadMedia(req, env)], ...teacherRoutes], 'teacher'),
  ...compile(studentRoutes, 'student'),
];

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;
  // Chống giả mạo yêu cầu từ trang khác (CSRF): mọi yêu cầu thay đổi dữ liệu phải có header này
  if (method !== 'GET' && method !== 'HEAD' && request.headers.get('x-requested-with') !== 'bai-tap') {
    throw new HttpError(403, 'Yêu cầu không hợp lệ');
  }
  await ensureSchema(env.DB);
  let pathMatched = false;
  for (const r of ROUTES) {
    const m = r.re.exec(path);
    if (!m) continue;
    pathMatched = true;
    if (r.method !== method) continue;
    const params = {};
    r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
    let user = null;
    if (r.role) {
      user = await currentUser(request, env);
      if (!user) throw new HttpError(401, 'Em cần đăng nhập lại');
      if (r.role !== 'any' && user.role !== r.role) throw new HttpError(403, 'Không có quyền truy cập');
    }
    return r.handler(request, env, params, user);
  }
  throw new HttpError(pathMatched ? 405 : 404, 'Không tìm thấy');
}

export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname;
    if (!path.startsWith('/api/') && !path.startsWith('/media/')) {
      return env.ASSETS ? env.ASSETS.fetch(request) : new Response('Not found', { status: 404 });
    }
    try {
      return await handle(request, env);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Máy chủ gặp lỗi, cô/em hãy thử lại sau ít phút.' }, 500);
    }
  },
};
