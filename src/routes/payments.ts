import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db';
import { authenticate, AuthedRequest } from '../auth';
import { fraudCheck } from '../external/fraud';
import { asyncHandler } from '../http';

export const paymentsRouter = Router();

const CreatePaymentBody = z.object({
  customerId: z.string().uuid(),
  amount: z.number().positive(),
  currency: z.string().length(3),
});

// POST /api/payments — runs a fraud check, then records the transaction.
paymentsRouter.post(
  '/',
  authenticate,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const parsed = CreatePaymentBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid payment payload', details: parsed.error.flatten() });
      return;
    }
    const { customerId, amount, currency } = parsed.data;

    const fraud = await fraudCheck({ customerId, amount, currency });
    const status = fraud.decision === 'deny' ? 'declined' : 'settled';

    const result = await pool.query(
      `INSERT INTO transactions (customer_id, amount, currency, status)
       VALUES ($1, $2, $3, $4)
       RETURNING id, customer_id, amount, currency, status, created_at`,
      [customerId, amount, currency, status],
    );
    res.status(201).json({ data: result.rows[0], fraud });
  }),
);
