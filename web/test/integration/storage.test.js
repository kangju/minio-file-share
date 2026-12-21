'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { Readable } = require('node:stream');
const { S3Client, ListBucketsCommand, CreateBucketCommand, DeleteBucketCommand, ListObjectsV2Command, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { createStorage } = require('../../src/storage');
const { createApp } = require('../../src/app');
const request = require('supertest');

const endpoint = process.env.MINIO_ENDPOINT;
const enabled = Boolean(endpoint && process.env.MINIO_ACCESS_KEY && process.env.MINIO_SECRET_KEY);

async function ready(client) {
  let lastError;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await client.send(new ListBucketsCommand({}));
      return;
    } catch (error) {
      lastError = error;
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
  throw lastError || new Error('MinIO readiness timed out');
}

test('storage streams put/list/get and cleans up aborted oversize uploads against MinIO', { skip: !enabled }, async t => {
  const config = {
    endpoint,
    accessKey: process.env.MINIO_ACCESS_KEY,
    secretKey: process.env.MINIO_SECRET_KEY,
    bucket: `test-${randomUUID()}`,
    maxUploadMb: 1
  };
  const client = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey } });
  await ready(client);
  await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  t.after(async () => {
    try {
      const objects = await client.send(new ListObjectsV2Command({ Bucket: config.bucket }));
      if (objects.Contents && objects.Contents.length > 0) {
        await client.send(new DeleteObjectsCommand({ Bucket: config.bucket,
          Delete: { Objects: objects.Contents.map(({ Key }) => ({ Key })) } }));
      }
      await client.send(new DeleteBucketCommand({ Bucket: config.bucket }));
    } finally { client.destroy(); }
  });
  const storage = createStorage(config);
  const id = randomUUID();
  await storage.put({ id, name: 'sample.txt', size: 7, stream: Readable.from(Buffer.from('payload')) });
  const listed = await storage.list({ max: 10 });
  assert.ok(listed.length <= 10);
  assert.ok(listed.some(item => item.id === id));
  const downloaded = await storage.get(id);
  const chunks = [];
  for await (const chunk of downloaded.stream) chunks.push(Buffer.from(chunk));
  assert.equal(Buffer.concat(chunks).toString(), 'payload');

  const oversizedId = randomUUID();
  await assert.rejects(storage.put({ id: oversizedId, name: 'large.bin', size: 1024 * 1024 + 1,
    stream: Readable.from(Buffer.alloc(1024 * 1024 + 1)) }), /size|limit|abort|too large/i);
  const afterOversize = await storage.list({ max: 100 });
  assert.ok(!afterOversize.some(item => item.id === oversizedId));
});

test('app rejects oversized MinIO uploads promptly, removes objects, and releases upload slots', { skip: !enabled }, async t => {
  const config = { endpoint, accessKey: process.env.MINIO_ACCESS_KEY, secretKey: process.env.MINIO_SECRET_KEY,
    bucket: `test-${randomUUID()}`, maxUploadMb: 1, origins: ['http://localhost'], maxConcurrentUploads: 1 };
  const client = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey } });
  await ready(client);
  await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  const storage = createStorage(config);
  t.after(async () => {
    try {
      const objects = await client.send(new ListObjectsV2Command({ Bucket: config.bucket }));
      if (objects.Contents?.length) await client.send(new DeleteObjectsCommand({ Bucket: config.bucket,
        Delete: { Objects: objects.Contents.map(({ Key }) => ({ Key })) } }));
      await client.send(new DeleteBucketCommand({ Bucket: config.bucket }));
    } finally { client.destroy(); }
  });
  const app = createApp({ storage, config });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existingIds = (await storage.list({ max: 100 })).map(item => item.id).sort();
    const started = Date.now();
    const oversized = await request(app).post('/api/files').set('Origin', 'http://localhost')
      .attach('file', Buffer.alloc(1024 * 1024 + 1), `too-large-${attempt}.bin`).timeout({ response: 5000, deadline: 5000 });
    assert.equal(oversized.status, 413);
    assert.ok(Date.now() - started < 5000);
    assert.deepEqual((await storage.list({ max: 100 })).map(item => item.id).sort(), existingIds);
    const normal = await request(app).post('/api/files').set('Origin', 'http://localhost')
      .attach('file', Buffer.from(`ok-${attempt}`), `ok-${attempt}.txt`);
    assert.equal(normal.status, 201);
  }
});

test('storage lists newest files first and respects max', { skip: !enabled }, async t => {
  const config = { endpoint, accessKey: process.env.MINIO_ACCESS_KEY, secretKey: process.env.MINIO_SECRET_KEY,
    bucket: `test-${randomUUID()}`, maxUploadMb: 1 };
  const client = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey } });
  await ready(client);
  await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  const storage = createStorage(config);
  t.after(async () => {
    try {
      const objects = await client.send(new ListObjectsV2Command({ Bucket: config.bucket }));
      if (objects.Contents?.length) await client.send(new DeleteObjectsCommand({ Bucket: config.bucket,
        Delete: { Objects: objects.Contents.map(({ Key }) => ({ Key })) } }));
      await client.send(new DeleteBucketCommand({ Bucket: config.bucket }));
    } finally { client.destroy(); }
  });
  const ids = [];
  for (let i = 0; i < 3; i += 1) {
    const id = randomUUID(); ids.push(id);
    await storage.put({ id, name: `file-${i}.txt`, size: 1, stream: Readable.from(Buffer.from('x')) });
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  const listed = await storage.list({ max: 2 });
  assert.equal(listed.length, 2);
  assert.deepEqual(listed.map(item => item.id), ids.slice().reverse().slice(0, 2));
});

test('UTF-8 multipart filename round-trips through listing and download headers', { skip: !enabled }, async t => {
  const config = { endpoint, accessKey: process.env.MINIO_ACCESS_KEY, secretKey: process.env.MINIO_SECRET_KEY,
    bucket: `test-${randomUUID()}`, maxUploadMb: 1, origins: ['http://localhost'] };
  const client = new S3Client({ endpoint, region: 'us-east-1', forcePathStyle: true,
    credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey } });
  await ready(client);
  await client.send(new CreateBucketCommand({ Bucket: config.bucket }));
  const storage = createStorage(config);
  t.after(async () => {
    try {
      const objects = await client.send(new ListObjectsV2Command({ Bucket: config.bucket }));
      if (objects.Contents?.length) await client.send(new DeleteObjectsCommand({ Bucket: config.bucket,
        Delete: { Objects: objects.Contents.map(({ Key }) => ({ Key })) } }));
      await client.send(new DeleteBucketCommand({ Bucket: config.bucket }));
    } finally { client.destroy(); }
  });
  const app = createApp({ storage, config });
  const boundary = 'integration-utf8-boundary';
  const filename = '日本語 テスト.txt';
  const body = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: text/plain\r\n\r\nhello\r\n--${boundary}--\r\n`, 'utf8');
  const uploaded = await request(app).post('/api/files').set('Origin', 'http://localhost')
    .set('Content-Type', `multipart/form-data; boundary=${boundary}`).send(body);
  assert.equal(uploaded.status, 201);
  assert.equal(uploaded.body.name, filename);
  const listing = await request(app).get('/api/files');
  assert.equal(listing.body.files[0].name, filename);
  const downloaded = await request(app).get(`/api/files/${uploaded.body.id}/download`);
  assert.match(downloaded.headers['content-disposition'], /filename\*=UTF-8''%E6%97%A5%E6%9C%AC%E8%AA%9E%20%E3%83%86%E3%82%B9%E3%83%88\.txt/);
});
