'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const http = require('node:http');
const { PassThrough } = require('node:stream');
const { createApp } = require('../../src/app');

function setup() {
  const records = new Map();
  const storage = {
    async put({ id, name, stream, size }) {
      const chunks = [];
      for await (const chunk of stream) chunks.push(Buffer.from(chunk));
      records.set(id, { id, name, size, body: Buffer.concat(chunks) });
    },
    async list() { return [...records.values()].map(({ body, ...item }) => item); },
    async get(id) { return records.get(id) || null; },
    async remove(id) { records.delete(id); }
  };
  const app = createApp({ storage, config: { maxUploadMb: 1, origins: ['http://localhost'] } });
  return { app, records };
}

test('uploads accept matching request hosts across host names, IPs, and ports', async () => {
  for (const host of ['files.example.com', '192.168.1.20:8080', 'localhost:8080']) {
    const { app } = setup();
    const response = await request(app).post('/api/files').set('Host', host).set('Origin', `http://${host}`)
      .attach('file', Buffer.from('hello'), 'hello.txt');
    assert.equal(response.status, 201, host);
  }
});

test('uploads reject foreign, absent, null, and scheme-mismatched origins', async () => {
  for (const origin of ['http://evil.example', null, 'null', 'https://files.example.com']) {
    const { app } = setup();
    let req = request(app).post('/api/files').set('Host', 'files.example.com');
    if (origin !== null) req = req.set('Origin', origin);
    assert.equal((await req.attach('file', Buffer.from('hello'), 'hello.txt')).status, 403, String(origin));
  }
});

test('configured origins and trusted proxy headers control origin checks', async () => {
  const makeApp = (config) => {
    const storage = { async put() {}, async list() { return []; }, async get() { return null; }, async remove() {} };
    return createApp({ storage, config: { maxUploadMb: 1, origins: [], trustProxy: false, ...config } });
  };
  assert.equal((await request(makeApp({ origins: ['https://files.example.com'] })).post('/api/files')
    .set('Host', '127.0.0.1:3000').set('Origin', 'https://files.example.com')
    .attach('file', Buffer.from('x'), 'x.txt')).status, 201);
  const forwarded = () => request(makeApp({ trustProxy: false })).post('/api/files')
    .set('Host', '127.0.0.1:3000').set('X-Forwarded-Host', 'files.example.com')
    .set('X-Forwarded-Proto', 'https').set('Origin', 'https://files.example.com')
    .attach('file', Buffer.from('x'), 'x.txt');
  assert.equal((await forwarded()).status, 403);
  assert.equal((await request(makeApp({ trustProxy: true })).post('/api/files').set('Host', '127.0.0.1:3000')
    .set('X-Forwarded-Host', 'files.example.com').set('X-Forwarded-Proto', 'https')
    .set('Origin', 'https://files.example.com').attach('file', Buffer.from('x'), 'x.txt')).status, 201);
});

test('POST /api/files stores a single file and returns a UUID, display name, and size', async () => {
  const { app } = setup();
  const response = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.from('hello'), 'hello.txt');
  assert.equal(response.status, 201);
  assert.match(response.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.equal(response.body.name, 'hello.txt');
  assert.equal(response.body.size, 5);
});

test('POST /api/files decodes a raw UTF-8 multipart filename', async () => {
  const { app } = setup();
  const boundary = 'utf8-boundary';
  const body = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="日本語 テスト.txt"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`, 'utf8');
  const response = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .set('Content-Type', `multipart/form-data; boundary=${boundary}`).send(body);
  assert.equal(response.status, 201);
  assert.equal(response.body.name, '日本語 テスト.txt');
});

test('GET /favicon.ico returns no content', async () => {
  const { app } = setup();
  const response = await request(app).get('/favicon.ico');
  assert.equal(response.status, 204);
});

test('POST /api/files rejects an oversized upload with 413 and leaves no object', async () => {
  const { app, records } = setup();
  const response = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.alloc(1024 * 1024 + 1), 'large.bin');
  assert.equal(response.status, 413);
  assert.equal(records.size, 0);
});

test('POST /api/files rejects empty and multiple files', async () => {
  const { app, records } = setup();
  const empty = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.alloc(0), 'empty.txt');
  assert.equal(empty.status, 400);
  const multiple = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.from('one'), 'one.txt').attach('file', Buffer.from('two'), 'two.txt');
  assert.equal(multiple.status, 400);
  assert.equal(records.size, 0);
});

test('POST /api/files rejects mismatched Origin', async () => {
  const { app, records } = setup();
  const response = await request(app).post('/api/files').set('Origin', 'http://evil.example')
    .attach('file', Buffer.from('hello'), 'hello.txt');
  assert.equal(response.status, 403);
  assert.equal(records.size, 0);
});

test('GET /api/files lists stored file metadata', async () => {
  const { app } = setup();
  await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.from('hello'), 'hello.txt');
  const response = await request(app).get('/api/files');
  assert.equal(response.status, 200);
  assert.equal(response.body.files.length, 1);
  assert.equal(response.body.files[0].name, 'hello.txt');
});

test('GET /api/config returns the configured upload limit', async () => {
  const { app } = setup();
  const response = await request(app).get('/api/config');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { maxUploadMb: 1 });
});

test('download validates UUIDs and returns 404 for an unknown UUID', async () => {
  const { app } = setup();
  assert.equal((await request(app).get('/api/files/nope/download')).status, 400);
  assert.equal((await request(app).get('/api/files/123e4567-e89b-42d3-a456-426614174000/download')).status, 404);
});

test('download streams the uploaded bytes with safe attachment headers and Unicode filename', async () => {
  const { app } = setup();
  const upload = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .attach('file', Buffer.from('download body'), '日本語.txt');
  const response = await request(app).get(`/api/files/${upload.body.id}/download`);
  assert.equal(response.status, 200);
  assert.match(response.headers['content-disposition'], /^attachment;/);
  assert.match(response.headers['content-disposition'], /filename\*=UTF-8''/);
  assert.equal(response.headers['content-type'], 'application/octet-stream');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.body.toString(), 'download body');
});

test('health check is healthy and delete API is unavailable', async () => {
  const { app } = setup();
  assert.equal((await request(app).get('/healthz')).status, 200);
  assert.equal((await request(app).delete('/api/files/123e4567-e89b-42d3-a456-426614174000')).status, 404);
});

test('adds global security headers and disables x-powered-by', async () => {
  const { app } = setup();
  const response = await request(app).get('/healthz');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.equal(response.headers['content-security-policy'], "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  assert.equal(response.headers['x-powered-by'], undefined);
});

test('client abort destroys download source and releases its concurrency slot', async t => {
  const sources = [];
  let gets = 0;
  const storage = {
    async list() { return []; }, async put() {}, async remove() {},
    async get() {
      gets += 1;
      const stream = new PassThrough();
      sources.push(stream);
      if (gets > 1) setImmediate(() => stream.end('second download'));
      else setImmediate(() => stream.write(Buffer.alloc(64 * 1024)));
      return { stream, name: 'download.bin' };
    }
  };
  const app = createApp({ storage, config: { maxUploadMb: 1, maxConcurrentDownloads: 1, downloadTimeoutMs: 2000 } });
  const server = app.listen(0);
  t.after(() => new Promise(resolve => server.close(resolve)));
  const address = server.address();
  await new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: address.port, path: '/api/files/123e4567-e89b-42d3-a456-426614174000/download' }, res => {
      res.once('data', () => { req.destroy(); resolve(); });
      res.once('error', resolve);
    });
    req.once('error', resolve);
    setTimeout(() => reject(new Error('first download did not start')), 1000).unref();
  });
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(sources[0].destroyed, true);
  const second = await request(server).get('/api/files/123e4567-e89b-42d3-a456-426614174000/download');
  assert.equal(second.status, 200);
  assert.equal(second.body.toString(), 'second download');
});
