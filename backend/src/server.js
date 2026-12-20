import http from 'node:http';
import app from './app.js';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';

const server = http.createServer(app);

async function start() {
  const dbResult = await connectDatabase();

  if (dbResult.connected) {
    console.log(`[db] ${dbResult.message}`);
  } else if (dbResult.configured) {
    console.warn(`[db] ${dbResult.message}`);
  } else {
    console.log(`[db] ${dbResult.message}`);
  }

  server.listen(env.port, () => {
    console.log(`[server] Blanket Run API listening on http://localhost:${env.port} (${env.nodeEnv})`);
  });
}

async function shutdown(signal) {
  console.log(`\n[server] Received ${signal}. Shutting down gracefully...`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch((error) => {
  console.error('[server] Fatal startup error:', error);
  process.exit(1);
});
