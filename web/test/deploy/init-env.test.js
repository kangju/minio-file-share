'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '../../..');
const script = path.join(root, 'scripts/init-env.sh');
function run(target, env = process.env) { return spawnSync('sh', [script, target], { cwd: root, env, encoding: 'utf8' }); }
test('init-env creates a protected env file in a target path containing spaces', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'init env test '));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const result = run(temp);
  assert.equal(result.status, 0, result.stderr);
  const file = path.join(temp, '.env');
  const content = fs.readFileSync(file);
  assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  const text = content.toString('utf8');
  assert.match(text.match(/^MINIO_ACCESS_KEY=(.*)$/m)[1], /^[a-f0-9]{32}$/);
  assert.match(text.match(/^MINIO_SECRET_KEY=(.*)$/m)[1], /^[a-f0-9]{64}$/);
  assert.ok(!text.includes('\r'));
  const example = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
  for (const line of example.split('\n')) {
    const match = line.match(/^([A-Z0-9_]+)=/);
    if (match && !['MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY'].includes(match[1])) assert.match(text, new RegExp(`^${match[1]}=`, 'm'));
  }
  const access = text.match(/^MINIO_ACCESS_KEY=(.*)$/m)[1];
  const secret = text.match(/^MINIO_SECRET_KEY=(.*)$/m)[1];
  assert.equal(`${result.stdout}${result.stderr}`.includes(access), false);
  assert.equal(`${result.stdout}${result.stderr}`.includes(secret), false);
  const before = fs.readFileSync(file);
  const second = run(temp);
  assert.notEqual(second.status, 0);
  assert.deepEqual(fs.readFileSync(file), before);
});

test('init-env removes partial output when openssl fails', t => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'init env failure '));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const fake = path.join(temp, 'fakebin'); fs.mkdirSync(fake);
  const openssl = path.join(fake, 'openssl'); fs.writeFileSync(openssl, '#!/bin/sh\nexit 1\n'); fs.chmodSync(openssl, 0o755);
  const target = path.join(temp, 'target'); fs.mkdirSync(target);
  const result = run(target, { ...process.env, PATH: `${fake}:${process.env.PATH}` });
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(path.join(target, '.env')), false);
});
