'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const composeFile = path.join(root, 'docker-compose.yml');
const version = spawnSync('docker', ['compose', 'version'], { encoding: 'utf8' });
const supported = version.status === 0;
function config(values = {}) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'compose config '));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => /^(PATH|HOME|DOCKER_)/.test(key)));
  Object.assign(env, values);
  const result = spawnSync('docker', ['compose', '--project-directory', temp, '-f', composeFile, 'config', '--format', 'json'], { env, encoding: 'utf8' });
  fs.rmSync(temp, { recursive: true, force: true });
  return result;
}
const required = { MINIO_ACCESS_KEY: 'a'.repeat(32), MINIO_SECRET_KEY: 'b'.repeat(64), MINIO_BUCKET: 'uploads' };
test('docker compose is available', { skip: !supported }, () => assert.equal(supported, true));
test('compose exposes configured web port and image settings', { skip: !supported }, () => {
  const defaults = JSON.parse(config(required).stdout);
  assert.deepEqual(defaults.services.web.ports.map(({ host_ip, published, target }) => [host_ip, String(published), target]), [['127.0.0.1', '8080', 3000]]);
  assert.equal(defaults.services.minio.image, 'cgr.dev/chainguard/minio:latest');
  assert.equal(defaults.services['minio-init'].image, 'cgr.dev/chainguard/minio:latest');
  const webEnv = defaults.services.web.environment;
  assert.equal(webEnv.WEB_ORIGIN, ''); assert.equal(webEnv.TRUST_PROXY, 'false');
  const custom = JSON.parse(config({ ...required, WEB_BIND: '0.0.0.0', WEB_PORT: '9000', MINIO_IMAGE: 'example/minio:test', WEB_ORIGIN: 'https://files.example.com', TRUST_PROXY: 'true' }).stdout);
  assert.deepEqual(custom.services.web.ports.map(({ host_ip, published, target }) => [host_ip, String(published), target]), [['0.0.0.0', '9000', 3000]]);
  assert.equal(custom.services.minio.image, 'example/minio:test'); assert.equal(custom.services['minio-init'].image, 'example/minio:test');
  assert.equal(custom.services.web.environment.WEB_ORIGIN, 'https://files.example.com'); assert.equal(custom.services.web.environment.TRUST_PROXY, 'true');
});
test('compose requires each MinIO credential setting', { skip: !supported }, () => {
  for (const key of Object.keys(required)) {
    const env = { ...required }; delete env[key];
    const result = config(env); assert.notEqual(result.status, 0); assert.match(`${result.stdout}${result.stderr}`, new RegExp(key));
  }
});
test('test compose honours configurable MinIO image and omits platform', () => {
  const text = fs.readFileSync(path.join(root, 'docker-compose.test.yml'), 'utf8');
  assert.match(text, /\$\{MINIO_IMAGE:-cgr\.dev\/chainguard\/minio:latest\}/);
  assert.equal(/^\s*platform\s*:/m.test(text), false);
});
