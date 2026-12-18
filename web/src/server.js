'use strict';

const { loadConfig } = require('./config');
const { createStorage } = require('./storage');
const { createApp } = require('./app');

const config = loadConfig();
config.origin = process.env.WEB_ORIGIN || undefined;
const storage = createStorage(config);
const server = createApp({ storage, config }).listen(config.port, '0.0.0.0');
server.requestTimeout = 130000;
server.headersTimeout = 135000;
server.keepAliveTimeout = 5000;

function shutdown() {
  server.close(() => {
    storage.client?.destroy();
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);
