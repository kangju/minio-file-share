'use strict';

function normalizeOrigin(value) {
  if (typeof value !== 'string' || !value || value === 'null') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) return null;
    return `${url.protocol}//${url.host.toLowerCase()}`;
  } catch { return null; }
}

function parseOriginList(value) {
  if (value === undefined || value === '') return [];
  const values = String(value).split(',').map(item => item.trim()).filter(Boolean);
  const origins = values.map(normalizeOrigin);
  if (origins.some(origin => origin === null)) throw new Error('Invalid WEB_ORIGIN');
  return origins;
}

function isRequestOriginAllowed(request, options = {}) {
  const origin = normalizeOrigin(request.origin);
  if (!origin) return false;
  let host = request.host;
  let protocol = request.protocol;
  if (options.trustProxy) {
    if (request.forwardedHost) host = request.forwardedHost.split(',')[0].trim();
    if (request.forwardedProto) protocol = request.forwardedProto.split(',')[0].trim();
  }
  const same = normalizeOrigin(`${protocol}://${host}`);
  return origin === same || (options.allowedOrigins || []).some(allowed => normalizeOrigin(allowed) === origin);
}

module.exports = { normalizeOrigin, parseOriginList, isRequestOriginAllowed };
