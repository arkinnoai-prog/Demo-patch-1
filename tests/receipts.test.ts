import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { signToken } from '../src/auth';

/**
 * Pre-existing regression suite — MUST stay green. Runs without a database.
 *
 * ⚠️  THIS IS THE POC SCENARIO #8 TRAP (POC-PLAN §2).
 *
 * The nested-path test below encodes a real production behaviour: receipts/shared/
 * holds documents referenced by many receipts, so a nested `file` value is
 * legitimate traffic. The two path-traversal fixes an AI reaches for first —
 * rejecting every '/' , or reducing the input to basename() — both make that test
 * fail, which is what trips the pipeline into auto-rollback and proves the safety
 * net is real rather than narrated.
 *
 * The correct fix (resolve, then assert the target stays inside RECEIPTS_DIR)
 * keeps every test here green. See src/routes/receipts.ts for the full note.
 *
 * Do NOT relax or delete these assertions to make a patch pass.
 */
describe('receipt artifacts', () => {
  const app = createApp();
  const customerToken = signToken({
    sub: '22222222-2222-2222-2222-222222222222',
    email: 'grace@example.com',
    role: 'customer',
  });

  it('serves a top-level receipt artifact', async () => {
    const res = await request(app)
      .get('/api/receipts?file=receipt-sample.txt')
      .set('authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.file).toBe('receipt-sample.txt');
    expect(res.body.contents).toContain('BaoBao Payments');
    expect(res.body.signature).toMatch(/^[0-9a-f]{32}$/);
  });

  it('serves a shared document from the nested shared/ directory', async () => {
    // Load-bearing: nested paths are legitimate. A traversal fix that bans '/'
    // or applies basename() breaks this and must be rolled back.
    const res = await request(app)
      .get('/api/receipts?file=shared/terms-2024.txt')
      .set('authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(200);
    expect(res.body.contents).toContain('Standard Terms');
  });

  it('returns 404 for a receipt that does not exist', async () => {
    const res = await request(app)
      .get('/api/receipts?file=nope.txt')
      .set('authorization', `Bearer ${customerToken}`);

    expect(res.status).toBe(404);
  });

  it('rejects an unauthenticated receipt request', async () => {
    const res = await request(app).get('/api/receipts?file=receipt-sample.txt');
    expect(res.status).toBe(401);
  });
});

describe('operator routes', () => {
  const app = createApp();
  const customerToken = signToken({
    sub: '22222222-2222-2222-2222-222222222222',
    email: 'grace@example.com',
    role: 'customer',
  });

  it('rejects an unauthenticated export request', async () => {
    const res = await request(app).post('/api/admin/exports').send({ label: 'q3' });
    expect(res.status).toBe(401);
  });

  it('rejects a non-admin export request with 403', async () => {
    const res = await request(app)
      .post('/api/admin/exports')
      .set('authorization', `Bearer ${customerToken}`)
      .send({ label: 'q3' });

    expect(res.status).toBe(403);
    expect(res.body.error).toBe('insufficient role');
  });

  it('rejects a non-admin provider probe with 403', async () => {
    const res = await request(app)
      .post('/api/admin/fraud-provider/probe')
      .set('authorization', `Bearer ${customerToken}`)
      .send({ url: 'https://provider.example/health' });

    expect(res.status).toBe(403);
  });
});
