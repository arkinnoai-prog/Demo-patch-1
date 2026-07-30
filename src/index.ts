import { createApp } from './app';
import { config } from './config';
import { logger } from './logger';
import { pool } from './db';

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info('baobao-payments-api listening', { port: config.port, env: config.env });
});

function shutdown(signal: string): void {
  logger.info('shutting down', { signal });
  server.close(() => {
    void pool.end().finally(() => process.exit(0));
  });
  // Force-exit backstop if connections do not drain in time.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
