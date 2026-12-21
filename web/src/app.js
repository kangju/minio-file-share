'use strict';

const express = require('express');
const Busboy = require('busboy');
const { randomUUID } = require('node:crypto');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { sanitizeFilename, buildContentDisposition } = require('./sanitize');
const { isRequestOriginAllowed } = require('./origin');

function createApp({ storage, config }) {
  if (!storage || !config) throw new TypeError('storage and config are required');
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; img-src 'self' data:; frame-ancestors 'none'"
    });
    next();
  });
  const maxBytes = config.maxUploadMb * 1024 * 1024;
  const maxActiveUploads = config.maxConcurrentUploads || 4;
  const maxActiveDownloads = config.maxConcurrentDownloads || 8;
  let uploads = 0;
  let downloads = 0;
  app.use(express.static(require('node:path').join(__dirname, '..', 'public'), { fallthrough: true }));
  app.get('/favicon.ico', (_req, res) => res.status(204).end());
  app.get('/healthz', (_req, res) => res.json({ status: 'ok' }));
  app.get('/api/config', (_req, res) => res.json({ maxUploadMb: config.maxUploadMb }));
  app.post('/api/files', (req, res) => {
    if (!isRequestOriginAllowed({ origin: req.get('Origin'), protocol: req.protocol, host: req.get('host'), forwardedHost: req.get('X-Forwarded-Host'), forwardedProto: req.get('X-Forwarded-Proto') }, { allowedOrigins: config.origins || [], trustProxy: config.trustProxy || false })) return res.status(403).json({ error: 'forbidden' });
    if (uploads >= maxActiveUploads) return res.status(503).json({ error: 'busy' });
    if (!/^multipart\/form-data\s*(;|$)/i.test(req.get('content-type') || '')) return res.status(400).json({ error: 'invalid request' });
    uploads += 1;
    let finalized = false;
    let failure = null;
    let fileCount = 0;
    let fieldCount = 0;
    let uploadPromise = null;
    let uploadId = null;
    let uploadName = null;
    let uploadSize = 0;
    let currentFile = null;
    let currentTransform = null;
    const fail = (code) => { if (!failure) failure = code; };
    const finalize = async () => {
      if (finalized) return;
      finalized = true;
      clearTimeout(timer);
      try {
        if (uploadPromise) await uploadPromise;
        if (fileCount !== 1) fail(400);
        if (!failure && uploadSize === 0) fail(400);
      } catch { if (!failure) failure = 500; }
      if (failure && uploadId) { try { await storage.remove(uploadId); } catch {} }
      uploads = Math.max(0, uploads - 1);
      if (res.headersSent || res.destroyed) return;
      if (failure) res.status(failure).json({ error: failure === 413 ? 'too large' : failure === 408 ? 'timeout' : failure === 400 ? 'invalid upload' : 'upload failed' });
      else res.status(201).json({ id: uploadId, name: uploadName, size: uploadSize });
    };
    const abortUpload = code => {
      fail(code);
      req.unpipe(parser);
      parser.destroy();
      currentFile?.destroy();
      currentTransform?.destroy(new Error('Upload cancelled'));
      void finalize();
    };
    const timer = setTimeout(() => abortUpload(408), config.uploadTimeoutMs || 120000);
    timer.unref?.();
    let parser;
    try { parser = Busboy({ headers: req.headers, defParamCharset: 'utf8', limits: { files: 2, fields: 10, parts: 12,
      fileSize: maxBytes + 1, fieldNameSize: 100, fieldSize: 1024 } }); }
    catch { clearTimeout(timer); uploads -= 1; return res.status(400).json({ error: 'invalid multipart' }); }
    req.once('aborted', () => abortUpload(400));
    res.once('close', () => { if (!res.writableEnded) abortUpload(400); });
    parser.on('file', (_field, file, info) => {
      fileCount += 1;
      currentFile = file;
      if (fileCount > 1) { fail(400); file.resume(); return; }
      const name = sanitizeFilename(info.filename);
      uploadId = randomUUID();
      uploadName = name;
      let size = 0;
      const counted = new Transform({ transform(chunk, _enc, callback) {
        size += chunk.length;
        uploadSize = size;
        if (size > maxBytes) { fail(413); callback(new Error('limit')); }
        else callback(null, chunk);
      } });
      currentTransform = counted;
      counted.on('error', () => file.resume());
      file.on('limit', () => fail(413));
      uploadPromise = Promise.resolve(storage.put({ id: uploadId, name, stream: counted, get size() { return size; } }));
      file.pipe(counted);
      uploadPromise.catch(() => { if (!failure) fail(500); });
    });
    parser.on('field', () => { fieldCount += 1; if (fieldCount > 10) fail(400); });
    parser.on('filesLimit', () => fail(400));
    parser.on('fieldsLimit', () => fail(400));
    parser.on('partsLimit', () => fail(400));
    parser.on('error', () => fail(400));
    parser.on('finish', finalize);
    req.pipe(parser);
  });
  app.get('/api/files', async (_req, res) => {
    try { res.json({ files: await storage.list({ max: 100 }) }); }
    catch { res.status(500).json({ error: 'unavailable' }); }
  });
  app.get('/api/files/:id/download', async (req, res) => {
    const id = req.params.id;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) return res.status(400).json({ error: 'invalid id' });
    if (downloads >= maxActiveDownloads) return res.status(503).json({ error: 'busy' });
    downloads += 1;
    let released = false;
    let stream = null;
    const release = () => { if (released) return; released = true; clearTimeout(timer); downloads = Math.max(0, downloads - 1); };
    const timer = setTimeout(() => { stream?.destroy(new Error('Download timed out')); res.destroy(); release(); }, config.downloadTimeoutMs || 120000);
    timer.unref?.();
    try {
      const item = await storage.get(id);
      if (!item) { release(); return res.status(404).json({ error: 'not found' }); }
      const name = sanitizeFilename(item.name || 'download');
      res.set({ 'Content-Type': 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': buildContentDisposition(name) });
      stream = item.stream || require('node:stream').Readable.from(item.body || []);
      res.once('close', () => { if (!res.writableEnded) { stream.destroy(); release(); } });
      await pipeline(stream, res);
      release();
    } catch { release(); if (!res.headersSent) res.status(500).json({ error: 'unavailable' }); }
  });
  return app;
}


module.exports = { createApp };
