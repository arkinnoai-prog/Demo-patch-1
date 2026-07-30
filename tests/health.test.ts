import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

// Pre-existing regression suite — must stay green (POC scenario #8: a patch that
// breaks these trips the pipeline into auto-rollback). Runs without a database.
describe('health + routing', () => {
  const app = createApp();

  it('GET /healthz returns ok with no dependencies', async () => {
    const res = await request(app).get('/healthz');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', service: 'baobao-payments-api' });
  });

  it('unknown route returns a 404 JSON body', async () => {
    const res = await request(app).get('/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('not found');
  });

  it('protected route rejects a missing bearer token', async () => {
    const res = await request(app).get('/api/transactions/search');
    expect(res.status).toBe(401);
  });
});
