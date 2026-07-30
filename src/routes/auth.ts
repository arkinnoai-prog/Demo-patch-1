import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db';
import { signToken } from '../auth';
import { asyncHandler } from '../http';

export const authRouter = Router();

const LoginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post(
  '/login',
  asyncHandler(async (req, res) => {
    const parsed = LoginBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'invalid credentials payload' });
      return;
    }
    const { email, password } = parsed.data;

    // Parameterized query — safe by design (contrast with the transactions
    // search route, which is the deliberate SQL-injection sink).
    const result = await pool.query(
      'SELECT id, email, role, password_demo FROM customers WHERE email = $1 LIMIT 1',
      [email],
    );
    const row = result.rows[0];
    // Demo-only credential check. Real user auth is Entra ID SSO at the Ba0Ba0 layer.
    if (!row || row.password_demo !== password) {
      res.status(401).json({ error: 'invalid email or password' });
      return;
    }

    const token = signToken({ sub: row.id, email: row.email, role: row.role });
    res.json({ token, tokenType: 'Bearer', expiresIn: '1h' });
  }),
);
