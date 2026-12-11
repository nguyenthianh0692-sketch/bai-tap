// Máy chủ thử nghiệm cục bộ (KHÔNG dùng khi triển khai thật):
// chạy Worker với D1 giả lập + đăng nhập giả qua /__test/login?email=...
// node tests/dev-server.mjs [cổng]
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import worker from '../worker/index.js';
import { makeEnv, setupFakeGoogle, googleToken, Client } from './helpers.js';

const PORT = Number(process.argv[2] || 8787);
const ROOT = new URL('../public/', import.meta.url).pathname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.woff2': 'font/woff2', '.xlsx': 'application/octet-stream', '.docx': 'application/octet-stream', '.svg': 'image/svg+xml', '.png': 'image/png' };

await setupFakeGoogle();
const env = makeEnv();
env.ASSETS = {
  async fetch(req) {
    let p = decodeURIComponent(new URL(req.url).pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = normalize(join(ROOT, p));
    if (!file.startsWith(ROOT)) return new Response('no', { status: 403 });
    try {
      return new Response(await readFile(file), { headers: { 'content-type': TYPES[extname(file)] || 'application/octet-stream' } });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  },
};

http
  .createServer(async (req, res) => {
    const url = `http://localhost:${PORT}${req.url}`;
    if (req.url.startsWith('/__test/login')) {
      const email = new URL(url).searchParams.get('email');
      const r = await worker.fetch(
        new Request(`http://localhost:${PORT}/api/auth/google`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-requested-with': 'bai-tap' },
          body: JSON.stringify({ credential: await googleToken(email) }),
        }),
        env,
      );
      res.writeHead(302, { location: '/', 'set-cookie': r.headers.get('set-cookie') || '' });
      return res.end(await r.text());
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await worker.fetch(new Request(url, { method: req.method, headers: req.headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body, duplex: 'half' }), env);
    const headers = {};
    r.headers.forEach((v, k) => (headers[k] = v));
    res.writeHead(r.status, headers);
    res.end(Buffer.from(await r.arrayBuffer()));
  })
  .listen(PORT, () => console.log(`Chạy thử tại http://localhost:${PORT}`));

export { env, Client };
