import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from './config';

export interface AuthClaims {
  sub: string; // customer id
  email: string;
  role: 'customer' | 'admin';
}

export interface AuthedRequest extends Request {
  auth?: AuthClaims;
}

export function signToken(claims: AuthClaims): string {
  // jsonwebtoken 8.5.1 is deliberately outdated (SCA target: CVE-2022-23529 et al.).
  return jwt.sign(claims, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

export function authenticate(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.header('authorization') ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    res.status(401).json({ error: 'missing bearer token' });
    return;
  }
  try {
    req.auth = jwt.verify(token, config.jwtSecret) as AuthClaims;
    next();
  } catch {
    res.status(401).json({ error: 'invalid token' });
  }
}

/**
 * Role gate for the operator routes. Must run after `authenticate`.
 *
 * Note for the POC: this is a genuine control, but the demo credentials in
 * `db/seed.sql` include an `admin` row whose password is published in the README,
 * so in practice "admin-only" is one published password away from anonymous. That
 * chain is deliberate — see VULNERABILITIES.md §4.
 */
export function requireRole(...roles: AuthClaims['role'][]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth || !roles.includes(req.auth.role)) {
      res.status(403).json({ error: 'insufficient role' });
      return;
    }
    next();
  };
}
