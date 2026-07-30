import express from 'express';
import cors from 'cors';
import { existsSync } from 'fs';
import { join } from 'path';
import { healthRouter } from './routes/health';
import { authRouter } from './routes/auth';
import { customersRouter } from './routes/customers';
import { transactionsRouter } from './routes/transactions';
import { paymentsRouter } from './routes/payments';
import { receiptsRouter } from './routes/receipts';
import { adminRouter } from './routes/admin';
import { logger } from './logger';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '256kb' }));

  app.use((req, _res, next) => {
    logger.debug('request', { method: req.method, path: req.path });
    next();
  });

  app.use('/', healthRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/customers', customersRouter);
  app.use('/api/transactions', transactionsRouter);
  app.use('/api/payments', paymentsRouter);
  app.use('/api/receipts', receiptsRouter);
  app.use('/api/admin', adminRouter);

  // Serve the built React UI (web/dist) as static files from the same origin, so
  // the whole demo is one container and one deploy. Guarded on the build
  // existing: in tests/CI (no build) this is skipped entirely, so the JSON 404
  // below still applies and the existing suite stays green. dist/app.js ->
  // ../web/dist ; src/app.ts -> ../web/dist (same relative path in both).
  const webDist = join(__dirname, '..', 'web', 'dist');
  if (existsSync(webDist)) {
    app.use(express.static(webDist));
    // SPA fallback: hand browser navigations (Accept: text/html) to index.html so
    // client-side routing works on refresh/deep-link. API paths, probes, and
    // non-HTML clients (which send no or */* Accept) fall through to the JSON 404,
    // so the API contract — including the unknown-route 404 — is unchanged.
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/api') ||
        req.path === '/healthz' ||
        req.path === '/readyz'
      ) {
        return next();
      }
      if (!(req.headers.accept ?? '').includes('text/html')) {
        return next();
      }
      res.sendFile(join(webDist, 'index.html'));
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'not found' });
  });

  // Central error handler.
  app.use(
    (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      logger.error('unhandled error', { err: err.message });
      res.status(500).json({ error: 'internal error' });
    },
  );

  return app;
}
