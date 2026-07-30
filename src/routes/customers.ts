import { Router } from 'express';
import { pick } from 'lodash';
import { pool } from '../db';
import { authenticate, AuthedRequest } from '../auth';
import { asyncHandler } from '../http';

export const customersRouter = Router();

// GET /api/customers/:id — parameterized, safe.
customersRouter.get(
  '/:id',
  authenticate,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const result = await pool.query(
      'SELECT id, email, full_name, role, created_at FROM customers WHERE id = $1',
      [req.params.id],
    );
    if (result.rows.length === 0) {
      res.status(404).json({ error: 'customer not found' });
      return;
    }
    res.json({ data: pick(result.rows[0], ['id', 'email', 'full_name', 'role', 'created_at']) });
  }),
);
