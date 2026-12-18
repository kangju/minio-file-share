'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { formatBytes, fileIconForName } = require('../../public/app');

test('formatBytes returns readable byte units', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(27), '27 B');
  assert.equal(formatBytes(1024), '1 KB');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(1024 * 1024), '1 MB');
});

test('fileIconForName selects an icon category from the extension', () => {
  assert.equal(fileIconForName('photo.JPEG'), 'image');
  assert.equal(fileIconForName('report.pdf'), 'pdf');
  assert.equal(fileIconForName('backup.tar.gz'), 'archive');
  assert.equal(fileIconForName('script.js'), 'code');
  assert.equal(fileIconForName('notes.txt'), 'document');
  assert.equal(fileIconForName('unknown.bin'), 'file');
});
