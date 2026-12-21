'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../../..');
test('deployment documentation uses portable examples', () => {
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const text of [readme, env]) for (const term of ['home.arpa', '18090', 'nginx-home']) assert.equal(text.includes(term), false);
  assert.equal(fs.existsSync(path.join(root, 'deploy/nginx-file-share.conf')), false);
  const nginx = fs.readFileSync(path.join(root, 'deploy/nginx.conf.example'), 'utf8');
  for (const term of ['server_name files.example.com', 'proxy_pass http://127.0.0.1:8080', 'proxy_set_header X-Forwarded-Proto', 'proxy_request_buffering off', 'client_max_body_size']) assert.ok(nginx.includes(term));
  for (const term of ['home.arpa', 'proxy-common.inc', 'connection_upgrade']) assert.equal(nginx.includes(term), false);
  assert.ok(fs.readFileSync(path.join(root, 'deploy/Caddyfile.example'), 'utf8').includes('reverse_proxy 127.0.0.1:8080'));
  for (const term of ['WEB_BIND', 'WEB_PORT', 'MINIO_IMAGE', 'TRUST_PROXY']) assert.ok(env.includes(term));
  for (const term of ['WEB_BIND', 'WEB_PORT', 'MINIO_IMAGE', 'TRUST_PROXY', 'WEB_ORIGIN']) assert.ok(readme.includes(term));
  assert.ok(readme.includes('Upgrading'));
});
