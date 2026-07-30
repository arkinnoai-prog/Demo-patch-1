import { Router } from 'express';
import moment from 'moment';
import { pool } from '../db';
import { authenticate, AuthedRequest } from '../auth';
import { asyncHandler } from '../http';

export const transactionsRouter = Router();

/**
 * GET /api/transactions/search?status=
 *
 * Returns the authenticated caller's transactions, filtered by status.
 *
 * ⚠️  DELIBERATE VULNERABILITY — SQL injection (CWE-89).
 *
 * The `status` query parameter (user-controlled) is concatenated directly into
 * the SQL string and passed to `pool.query`. This is the seeded SAST finding
 * for the Ba0Ba0 POC (scenario #2): detected by CodeQL `js/sql-injection`,
 * remediated by an AI-authored code-fix PR. The expected fix is a parameterized
 * query — see VULNERABILITIES.md.
 *
 * The `customer_id` predicate is intentionally scoped to the authenticated
 * principal (a trusted, verified JWT claim), so the ONLY injectable value is
 * `status`. Exploiting it (a tautology) overrides that scope and exfiltrates
 * every customer's rows:
 *   GET /api/transactions/search?status=settled' OR '1'='1
 */
transactionsRouter.get(
  '/search',
  authenticate,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const status = String(req.query.status ?? 'settled');
    const customerId = req.auth!.sub; // trusted: set by `authenticate`, not user input

    const sql =
      'SELECT id, customer_id, amount, currency, status, created_at ' +
      'FROM transactions ' +
      "WHERE customer_id = '" + customerId + "' " +
      "AND status = '" + status + "' " +
      'ORDER BY created_at DESC LIMIT 100';

    const result = await pool.query(sql); // <-- taint sink (js/sql-injection)
    res.json({
      query: { status },
      count: result.rows.length,
      data: result.rows.map((row) => ({
        ...row,
        created_at: moment(row.created_at).toISOString(),
      })),
    });
  }),
);

// GET /api/transactions/:id — parameterized, safe (contrast with /search).
transactionsRouter.get(
  '/:id',
  authenticate,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const result = await pool.query(
      'SELECT id, customer_id, amount, currency, status, created_at FROM transactions WHERE id = $1',
      [req.params.id],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'transaction not found' });
      return;
    }
    res.json({ data: result.rows[0] });
  }),
);
