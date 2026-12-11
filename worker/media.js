// Ảnh, bản đồ cho câu hỏi. Lưu vào R2 nếu có binding MEDIA,
// nếu không thì lưu thẳng trong D1 (bảng media) — không cần bật R2.
import { q, json, fail, now, randomHex } from './util.js';

const MAX_BYTES = 1_500_000;
const TYPES = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
};
const KEY_RE = /^[a-z0-9]{16,64}\.(png|jpg|jpeg|gif|webp|svg)$/;

export async function uploadMedia(request, env) {
  const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = TYPES[mime];
  if (!ext) fail(400, 'Chỉ nhận ảnh PNG, JPG, GIF, WEBP hoặc SVG');
  const data = new Uint8Array(await request.arrayBuffer());
  if (!data.length) fail(400, 'Ảnh trống');
  if (data.length > MAX_BYTES) fail(413, 'Ảnh quá lớn (tối đa 1,5 MB). Hãy thu nhỏ ảnh rồi thử lại.');
  const key = `${randomHex(12)}.${ext}`;
  if (env.MEDIA) {
    await env.MEDIA.put(key, data, { httpMetadata: { contentType: mime } });
  } else {
    await q.run(env.DB, `INSERT INTO media(key, mime, data, size, created_at) VALUES(?,?,?,?,?)`, key, mime, data, data.length, now());
  }
  return json({ key });
}

export async function serveMedia(key, env) {
  if (!KEY_RE.test(key)) fail(404, 'Không tìm thấy ảnh');
  const headers = { 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' };
  if (key.endsWith('.svg')) headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'";
  if (env.MEDIA) {
    const obj = await env.MEDIA.get(key);
    if (obj) return new Response(obj.body, { headers: { ...headers, 'content-type': obj.httpMetadata?.contentType || 'application/octet-stream' } });
  }
  const row = await q.first(env.DB, `SELECT mime, data FROM media WHERE key = ?`, key);
  if (!row) fail(404, 'Không tìm thấy ảnh');
  const bytes = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data);
  return new Response(bytes, { headers: { ...headers, 'content-type': row.mime } });
}
