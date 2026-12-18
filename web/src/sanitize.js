'use strict';

function sanitizeFilename(input) {
  const cleaned = String(input || '').replace(/[\x00-\x1f\x7f-\x9f]/g, '').slice(0, 255);
  return cleaned || 'download';
}

function buildContentDisposition(input) {
  const name = sanitizeFilename(String(input || '').split(/[\r\n]/, 1)[0]);
  const fallback = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

module.exports = { sanitizeFilename, buildContentDisposition };
