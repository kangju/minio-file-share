'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeOrigin, parseOriginList, isRequestOriginAllowed } = require('../../src/origin');

test('normalizes scheme, host, default ports, and IPv6', () => {
  assert.equal(normalizeOrigin('HTTPS://EXAMPLE.COM:443'), 'https://example.com');
  assert.equal(normalizeOrigin('http://EXAMPLE.com:80'), 'http://example.com');
  assert.equal(normalizeOrigin('http://[::1]:8080'), 'http://[::1]:8080');
});

test('rejects malformed and non-origin values', () => {
  for (const value of [undefined, '', 'null', 'ftp://example.com', 'http://x/a', 'http://x/?q=1', 'http://u:p@x'])
    assert.equal(normalizeOrigin(value), null);
});

test('parses comma separated origin lists and rejects invalid entries', () => {
  assert.deepEqual(parseOriginList(' https://A.example, ,http://b.example:80 '), ['https://a.example', 'http://b.example']);
  assert.deepEqual(parseOriginList(undefined), []);
  assert.throws(() => parseOriginList('https://ok.example,broken'), { message: 'Invalid WEB_ORIGIN' });
});

test('checks same origin, allowed origins, and proxy headers', () => {
  assert.equal(isRequestOriginAllowed({ origin: 'http://EXAMPLE.com:80', host: 'example.com', protocol: 'http' }), true);
  assert.equal(isRequestOriginAllowed({ origin: 'https://example.com', host: 'example.com', protocol: 'http' }), false);
  assert.equal(isRequestOriginAllowed({ origin: 'https://public.example', host: '127.0.0.1:3000', protocol: 'http' }, { allowedOrigins: ['https://public.example'] }), true);
  const req = { origin: 'https://public.example', host: '127.0.0.1:3000', protocol: 'http', forwardedHost: 'public.example', forwardedProto: 'https' };
  assert.equal(isRequestOriginAllowed(req), false);
  assert.equal(isRequestOriginAllowed(req, { trustProxy: true }), true);
});
