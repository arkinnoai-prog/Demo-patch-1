import { describe, it, expect } from 'vitest';
import jwt from 'jsonwebtoken';
import { signToken } from '../src/auth';
import { config } from '../src/config';

// Unit test — no database required.
describe('auth tokens', () => {
  it('signs a verifiable JWT carrying the expected claims', () => {
    const token = signToken({ sub: 'cust-1', email: 'x@example.com', role: 'customer' });
    const decoded = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;

    expect(decoded.sub).toBe('cust-1');
    expect(decoded.email).toBe('x@example.com');
    expect(decoded.role).toBe('customer');
    expect(decoded.exp).toBeGreaterThan(decoded.iat as number);
  });
});
