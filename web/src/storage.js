'use strict';

const { S3Client, PutObjectCommand, ListObjectsV2Command, GetObjectCommand, DeleteObjectCommand, HeadObjectCommand } = require('@aws-sdk/client-s3');
const { Upload } = require('@aws-sdk/lib-storage');
const { Transform } = require('node:stream');
const { pipeline } = require('node:stream/promises');

function createStorage(config) {
  const client = config.client || new S3Client({ endpoint: config.endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
    requestHandler: undefined });
  const maxBytes = (config.maxUploadMb || 100) * 1024 * 1024;
  async function remove(id) {
    await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: id }));
  }
  return {
    client,
    async put({ id, name, stream, size }) {
      if (Number.isFinite(size) && size > maxBytes) throw new Error('Upload exceeds size limit');
      let count = 0;
      const guarded = new Transform({ transform(part, encoding, callback) {
        count += part.length;
        if (count > maxBytes) callback(new Error('Upload exceeds size limit'));
        else callback(null, part);
      } });
      const upload = new Upload({ client, params: { Bucket: config.bucket, Key: id, Body: guarded,
        Metadata: { name: encodeURIComponent(name).slice(0, 1024) }, ContentType: 'application/octet-stream' },
        queueSize: 2, partSize: 5 * 1024 * 1024, leavePartsOnError: false });
      const piping = pipeline(stream, guarded);
      try { await Promise.all([upload.done(), piping]); }
      catch (err) {
        stream.destroy?.(err);
        guarded.destroy(err);
        try { await upload.abort(); } catch {}
        try { await remove(id); } catch {}
        throw err;
      }
    },
    async list({ max = 100 } = {}) {
      const wanted = Math.max(0, Math.min(Number.isFinite(max) ? Math.floor(max) : 100, 1000));
      if (!wanted) return [];
      const objects = [];
      let token;
      while (objects.length < 1000) {
        const result = await client.send(new ListObjectsV2Command({ Bucket: config.bucket,
          MaxKeys: Math.min(1000, 1000 - objects.length), ContinuationToken: token }));
        objects.push(...(result.Contents || []).filter(item => item.Key));
        if (!result.IsTruncated || !result.NextContinuationToken) break;
        token = result.NextContinuationToken;
      }
      objects.sort((a, b) => new Date(b.LastModified || 0) - new Date(a.LastModified || 0));
      const selected = objects.slice(0, wanted);
      const names = new Array(selected.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(8, selected.length) }, async () => {
        while (next < selected.length) {
          const index = next++;
          const item = selected[index];
        let name = item.Key;
        try {
          const metadata = await client.send(new HeadObjectCommand({ Bucket: config.bucket, Key: item.Key }));
          name = decodeName(metadata.Metadata?.name, item.Key);
        } catch {}
          names[index] = { id: item.Key, name, size: item.Size || 0, lastModified: item.LastModified || null };
        }
      }));
      return names;
    },
    async get(id) {
      try {
        const result = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: id }));
        return { stream: result.Body, size: result.ContentLength, name: decodeName(result.Metadata?.name, id) };
      } catch (err) { if (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404) return null; throw err; }
    },
    remove
  };
}

function decodeName(value, fallback) { try { return decodeURIComponent(value || fallback); } catch { return fallback; } }

module.exports = { createStorage };
