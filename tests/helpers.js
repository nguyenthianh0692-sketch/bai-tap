// Môi trường giả lập để kiểm thử: D1 (bằng node:sqlite) + Google đăng nhập giả.
import { DatabaseSync } from 'node:sqlite';
import worker from '../worker/index.js';
import { _resetSchemaFlag } from '../worker/schema.js';

const fix = (p) => (typeof p === 'boolean' ? (p ? 1 : 0) : p === undefined ? null : p);

class Stmt {
  constructor(db, sql, params = []) {
    this.db = db;
    this.sql = sql;
    this.params = params.map(fix);
  }
  bind(...p) {
    return new Stmt(this.db, this.sql, p);
  }
  _rows() {
    return this.db.prepare(this.sql).all(...this.params).map((r) => ({ ...r }));
  }
  async first(col) {
    const r = this.db.prepare(this.sql).get(...this.params);
    if (!r) return null;
    return col ? r[col] : { ...r };
  }
  async all() {
    return { results: this._rows(), success: true };
  }
  async run() {
    const r = this.db.prepare(this.sql).run(...this.params);
    return { success: true, meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
  }
  _exec() {
    if (/^\s*(SELECT|WITH)/i.test(this.sql)) return { results: this._rows() };
    const r = this.db.prepare(this.sql).run(...this.params);
    return { meta: { last_row_id: Number(r.lastInsertRowid), changes: r.changes } };
  }
}

export class FakeD1 {
  constructor() {
    this.db = new DatabaseSync(':memory:');
    this.db.exec('PRAGMA foreign_keys = ON');
  }
  prepare(sql) {
    return new Stmt(this.db, sql);
  }
  async batch(stmts) {
    this.db.exec('BEGIN');
    try {
      const out = stmts.map((s) => s._exec());
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
}

// ---- Google giả ----
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
let keyPair, jwk;
export async function setupFakeGoogle() {
  keyPair = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify'],
  );
  jwk = { ...(await crypto.subtle.exportKey('jwk', keyPair.publicKey)), kid: 'test-kid', use: 'sig', alg: 'RS256' };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://www.googleapis.com/oauth2/v3/certs')) {
      return new Response(JSON.stringify({ keys: [jwk] }), { headers: { 'cache-control': 'max-age=3600' } });
    }
    return realFetch(url, init);
  };
}

export async function googleToken(email, overrides = {}, signWith = null) {
  const header = { alg: 'RS256', kid: 'test-kid', typ: 'JWT' };
  const payload = {
    iss: 'https://accounts.google.com', aud: 'test-client', sub: 'sub-' + email, email, email_verified: true,
    name: 'Tên ' + email, picture: 'https://example.com/a.png',
    iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, ...overrides,
  };
  const data = `${enc(header)}.${enc(payload)}`;
  const key = signWith || keyPair.privateKey;
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(data));
  return `${data}.${Buffer.from(sig).toString('base64url')}`;
}

export function makeEnv() {
  _resetSchemaFlag();
  return { DB: new FakeD1(), GOOGLE_CLIENT_ID: 'test-client', ADMIN_EMAIL: 'co.hoa@gmail.com' };
}

// Trình khách gọi API, tự giữ cookie
export class Client {
  constructor(env) {
    this.env = env;
    this.cookie = '';
  }
  async call(method, path, body, extraHeaders = {}) {
    const headers = { 'x-requested-with': 'bai-tap', ...extraHeaders };
    if (this.cookie) headers.cookie = this.cookie;
    let payload;
    if (body instanceof Uint8Array) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await worker.fetch(new Request('https://app.test' + path, { method, headers, body: payload }), this.env);
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
  get(p) { return this.call('GET', p); }
  post(p, b = {}) { return this.call('POST', p, b); }
  put(p, b = {}) { return this.call('PUT', p, b); }
  del(p) { return this.call('DELETE', p); }
  async login(email) {
    const r = await this.post('/api/auth/google', { credential: await googleToken(email) });
    return r;
  }
}
