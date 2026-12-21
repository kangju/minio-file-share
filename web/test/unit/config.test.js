'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadConfig } = require('../../src/config');

const credentials = {
  MINIO_ENDPOINT: 'http://minio:9000',
  MINIO_ACCESS_KEY: 'access-key',
  MINIO_SECRET_KEY: 'secret-key',
  MINIO_BUCKET: 'uploads'
};

test('loads required environment values and defaults', () => {
  assert.deepEqual(loadConfig(credentials), {
    endpoint: 'http://minio:9000',
    accessKey: 'access-key',
    secretKey: 'secret-key',
    bucket: 'uploads',
    maxUploadMb: 100,
    port: 3000,
    origins: [],
    trustProxy: false
  });
});

test('parses origin lists and proxy trust settings', () => {
  assert.deepEqual(loadConfig({ ...credentials, WEB_ORIGIN: ' https://a.example, ,http://b.example ' }).origins,
    ['https://a.example', 'http://b.example']);
  assert.throws(() => loadConfig({ ...credentials, WEB_ORIGIN: 'bad' }), /^Error: Invalid WEB_ORIGIN$/);
  assert.equal(loadConfig({ ...credentials, TRUST_PROXY: 'true' }).trustProxy, true);
  assert.equal(loadConfig({ ...credentials, TRUST_PROXY: 'false' }).trustProxy, false);
  assert.throws(() => loadConfig({ ...credentials, TRUST_PROXY: 'yes' }), /^Error: Invalid TRUST_PROXY$/);
});

test('loads configured upload limit and port as numbers', () => {
  const config = loadConfig({ ...credentials, MAX_UPLOAD_MB: '12', PORT: '8080' });
  assert.equal(config.maxUploadMb, 12);
  assert.equal(config.port, 8080);
});

test('throws when credentials or required MinIO configuration is missing', () => {
  for (const key of ['MINIO_ENDPOINT', 'MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY', 'MINIO_BUCKET']) {
    const env = { ...credentials };
    delete env[key];
    assert.throws(() => loadConfig(env), new RegExp(key));
  }
});

test('rejects invalid numeric configuration', () => {
  assert.throws(() => loadConfig({ ...credentials, PORT: '0' }), /PORT/);
  assert.throws(() => loadConfig({ ...credentials, MAX_UPLOAD_MB: '-1' }), /MAX_UPLOAD_MB/);
});
