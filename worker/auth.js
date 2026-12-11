// Xác minh Google ID token bằng WebCrypto (không cần thư viện ngoài)
// và quản lý phiên đăng nhập.
import { HttpError, q, randomHex, parseCookies, now } from './util.js';

const JWKS_URL = 'https://www.googleapis.com/oauth2/v3/certs';
const ISSUERS = ['accounts.google.com', 'https://accounts.google.com'];
const SESSION_DAYS = 30;
let jwksCache = { keys: null, expires: 0 };

function b64urlBytes(s) {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s) {
  return JSON.parse(new TextDecoder().decode(b64urlBytes(s)));
}

async function getKeys(force = false) {
  if (!force && jwksCache.keys && jwksCache.expires > now()) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new HttpError(502, 'Không kết nối được tới Google để kiểm tra đăng nhập');
  const body = await res.json();
  const m = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
  jwksCache = { keys: body.keys || [], expires: now() + (m ? Number(m[1]) * 1000 : 3600_000) };
  return jwksCache.keys;
}

export async function verifyGoogleIdToken(token, clientId) {
  if (!clientId) throw new HttpError(500, 'Chưa cấu hình GOOGLE_CLIENT_ID');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Mã đăng nhập không hợp lệ');
  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    throw new HttpError(401, 'Mã đăng nhập không hợp lệ');
  }
  if (header.alg !== 'RS256') throw new HttpError(401, 'Mã đăng nhập không hợp lệ');
  let keys = await getKeys();
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await getKeys(true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new HttpError(401, 'Mã đăng nhập không hợp lệ');
  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const ok = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) throw new HttpError(401, 'Chữ ký đăng nhập không hợp lệ');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(clientId)) throw new HttpError(401, 'Mã đăng nhập không dành cho ứng dụng này');
  if (!ISSUERS.includes(payload.iss)) throw new HttpError(401, 'Mã đăng nhập không phải của Google');
  if (!payload.exp || payload.exp * 1000 < now() - 60_000) throw new HttpError(401, 'Phiên đăng nhập Google đã hết hạn, hãy thử lại');
  if (!(payload.email_verified === true || payload.email_verified === 'true')) {
    throw new HttpError(401, 'Gmail chưa được xác minh');
  }
  return payload;
}

export function adminEmails(env) {
  return String(env.ADMIN_EMAIL || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export async function login(env, credential) {
  const p = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID);
  const email = String(p.email || '').toLowerCase();
  const db = env.DB;
  let role, studentId = null, name = p.name || email;
  if (adminEmails(env).includes(email)) {
    role = 'teacher';
  } else {
    const st = await q.first(db, `SELECT * FROM students WHERE email = ? AND active = 1`, email);
    if (!st) {
      throw new HttpError(
        403,
        `Tài khoản ${email} chưa có trong danh sách lớp. Em hãy báo cô giáo để được thêm vào nhé.`,
      );
    }
    role = 'student';
    studentId = st.id;
    name = st.full_name;
    await q.run(db, `UPDATE students SET google_sub=?, avatar_url=?, last_login_at=? WHERE id=?`, p.sub, p.picture || null, now(), st.id);
  }
  const id = randomHex(32);
  const t = now();
  await db.batch([
    q.stmt(db, `DELETE FROM sessions WHERE expires_at < ?`, t),
    q.stmt(
      db,
      `INSERT INTO sessions(id,email,role,student_id,name,picture,created_at,expires_at) VALUES(?,?,?,?,?,?,?,?)`,
      id, email, role, studentId, name, p.picture || null, t, t + SESSION_DAYS * 86400_000,
    ),
  ]);
  return { id, role };
}

export function sessionCookie(id, request) {
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `sid=${id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

export function clearCookie() {
  return `sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

// Trả về thông tin người dùng hiện tại hoặc null
export async function currentUser(request, env) {
  const sid = parseCookies(request.headers.get('cookie')).sid;
  if (!sid || !/^[0-9a-f]{64}$/.test(sid)) return null;
  const s = await q.first(env.DB, `SELECT * FROM sessions WHERE id = ? AND expires_at > ?`, sid, now());
  if (!s) return null;
  if (s.role === 'teacher') {
    if (!adminEmails(env).includes(s.email)) return null;
    return { sid, role: 'teacher', email: s.email, name: s.name, picture: s.picture };
  }
  const st = await q.first(
    env.DB,
    `SELECT s.*, c.name AS class_name FROM students s JOIN classes c ON c.id = s.class_id WHERE s.id = ? AND s.active = 1`,
    s.student_id,
  );
  if (!st) return null;
  return {
    sid,
    role: 'student',
    email: s.email,
    name: st.full_name,
    picture: s.picture,
    student: { id: st.id, full_name: st.full_name, class_id: st.class_id, class_name: st.class_name },
  };
}
