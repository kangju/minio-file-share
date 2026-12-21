'use strict';
const { parseOriginList } = require('./origin');

function loadConfig(env = process.env) {
  return loadFrom(env);
}

function loadFrom(env) {
  for (const key of ['MINIO_ENDPOINT', 'MINIO_ACCESS_KEY', 'MINIO_SECRET_KEY', 'MINIO_BUCKET']) {
    if (!env[key] || !String(env[key]).trim()) throw new Error(`Missing required configuration: ${key}`);
  }
  const integer = (key, fallback, min, max) => {
    const raw = env[key] === undefined ? String(fallback) : String(env[key]);
    if (!/^\d+$/.test(raw) || Number(raw) < min || Number(raw) > max) throw new Error(`Invalid ${key}`);
    return Number(raw);
  };
  let endpoint;
  try { endpoint = new URL(env.MINIO_ENDPOINT); } catch { throw new Error('Invalid MINIO_ENDPOINT'); }
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('Invalid MINIO_ENDPOINT');
  let trustProxy = false;
  if (env.TRUST_PROXY !== undefined) {
    if (env.TRUST_PROXY !== 'true' && env.TRUST_PROXY !== 'false') throw new Error('Invalid TRUST_PROXY');
    trustProxy = env.TRUST_PROXY === 'true';
  }
  return {
    endpoint: env.MINIO_ENDPOINT,
    accessKey: env.MINIO_ACCESS_KEY,
    secretKey: env.MINIO_SECRET_KEY,
    bucket: env.MINIO_BUCKET,
    maxUploadMb: integer('MAX_UPLOAD_MB', 100, 1, 10240),
    port: integer('PORT', 3000, 1, 65535),
    origins: parseOriginList(env.WEB_ORIGIN),
    trustProxy
  };
}

module.exports = { loadConfig };
