import { describe, it, beforeAll, afterAll, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app';
import { assertDbReachable, pool } from '../../src/db';

/**
 * DB-backed API tests.
 *
 * These auto-skip when no database is reachable, so the default `npm test` stays
 * green with zero infra. When the seeded Postgres is up (`docker compose up`, or
 * `npm run seed` against a local DB) they exercise the real routes end-to-end.
 * This is the runnable seam the platform's materialized red→green security test
 * (POC-PLAN §6) drops into — the SQLi regression spec goes under tests/api/.
 */
let dbReady = false;
const app = createApp();
const GRACE = '22222222-2222-2222-2222-222222222222';

async function login(email: string, password: string): Promise<string> {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  return res.body.token as string;
}

describe('transactions API (DB-backed)', () => {
  beforeAll(async () => {
    try {
      await assertDbReachable();
      dbReady = true;
    } catch {
      dbReady = false;
    }
  });

  afterAll(async () => {
    await pool.end().catch(() => undefined);
  });

  it("normal search returns only the caller's own rows", async (ctx) => {
    if (!dbReady) return ctx.skip();
    const token = await login('grace@example.com', 'demo-pass-grace');
    const res = await request(app)
      .get('/api/transactions/search?status=settled')
      .set('authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    const customers = [...new Set(res.body.data.map((r: { customer_id: string }) => r.customer_id))];
    expect(customers).toEqual([GRACE]);
  });

  it('rejects an unauthenticated search', async (ctx) => {
    if (!dbReady) return ctx.skip();
    const res = await request(app).get('/api/transactions/search?status=settled');
    expect(res.status).toBe(401);
  });
});
