/**
 * Start Server
 * Initializes and starts the Express server
 */

import http from 'http';
import { Express } from 'express';

type ServerConfig = {
  port: number;
  environment: string;
};

/** On nodemon restarts the previous process can hold the port briefly while it exits. */
const LISTEN_RETRY_MS = 500;
const LISTEN_MAX_ATTEMPTS = 30;
const HOST = '127.0.0.1';

/**
 * Initializes and starts the Express server bound to 127.0.0.1.
 * Retries for ~15s when the port is still held by an exiting process instead of crashing.
 */
export const startServer = (app: Express, config: ServerConfig): http.Server => {
  const { port, environment } = config;

  const server = http.createServer(app);
  let attempt = 1;

  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') {
      console.error('❌ [server.startServer] Server error', { code: error.code, message: error.message });
      throw error;
    }
    if (attempt >= LISTEN_MAX_ATTEMPTS) {
      console.error('❌ [server.startServer] Port still in use, giving up', {
        port,
        attempts: attempt,
        hint: `Find the holder with: lsof -iTCP:${port} -sTCP:LISTEN`,
      });
      process.exit(1);
    }
    console.warn('⚠️ [server.startServer] Port in use, retrying', {
      port,
      attempt,
      maxAttempts: LISTEN_MAX_ATTEMPTS,
      retryInMs: LISTEN_RETRY_MS,
    });
    attempt += 1;
    setTimeout(() => server.listen(port, HOST), LISTEN_RETRY_MS);
  });

  server.on('listening', () => {
    console.log('');
    console.log('='.repeat(50));
    console.log(`🚀 Luckee Hub Express Server`);
    console.log('='.repeat(50));
    console.log(`Environment: ${environment}`);
    console.log(`Port: ${port}`);
    console.log(`URL: http://${HOST}:${port}`);
    console.log(`Health Check: http://${HOST}:${port}/api/health`);
    if (attempt > 1) {
      console.log(`(bound after ${attempt} attempts)`);
    }
    console.log('='.repeat(50));
    console.log('');
  });

  server.listen(port, HOST);
  return server;
};
