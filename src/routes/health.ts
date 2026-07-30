import { Router } from 'express';
import { assertDbReachable } from '../db';
import { asyncHandler } from '../http';

export const healthRouter = Router();

// Liveness probe — no dependencies. Used by the Container Apps liveness check.
healthRouter.get('/healthz', (_req, res) => {
  res.json({ status: 'ok', service: 'baobao-payments-api' });
});

// Readiness probe — verifies DB connectivity.
healthRouter.get(
  '/readyz',
  asyncHandler(async (_req, res) => {
    try {
      await assertDbReachable();
      res.json({ status: 'ready' });
    } catch (err) {
      res.status(503).json({ status: 'unavailable', error: (err as Error).message });
    }
  }),
);
