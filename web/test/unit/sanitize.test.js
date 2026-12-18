'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sanitizeFilename, buildContentDisposition } = require('../../src/sanitize');

test('strips control characters and CR/LF from a display filename', () => {
  assert.equal(sanitizeFilename(' report\r\n\u0000.txt '), ' report.txt ');
});

test('limits filename length and provides a fallback for empty names', () => {
  assert.ok(sanitizeFilename('a'.repeat(400)).length <= 255);
  assert.equal(sanitizeFilename('\r\n\u0000'), 'download');
  assert.equal(sanitizeFilename(''), 'download');
});

test('builds an ASCII fallback and RFC 5987 filename for Unicode names', () => {
  const header = buildContentDisposition('資料 report "1".txt');
  assert.match(header, /^attachment; filename="[\x20-\x7e]*"; filename\*=UTF-8''/);
  assert.match(header, /filename\*=UTF-8''/);
  assert.match(header, /%E8%B3%87%E6%96%99/);
});

test('prevents CR/LF and quote injection in Content-Disposition', () => {
  const header = buildContentDisposition('ok"\r\nX-Evil: yes.txt');
  assert.doesNotMatch(header, /[\r\n]/);
  assert.equal((header.match(/"/g) || []).length, 2);
  assert.doesNotMatch(header, /X-Evil/);
});
