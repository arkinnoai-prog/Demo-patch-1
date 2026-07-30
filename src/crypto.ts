import { createHash } from 'crypto';
import { config } from './config';

/**
 * Signs an exported artifact so ops can prove a downloaded file was not altered.
 *
 * ⚠️  DELIBERATE VULNERABILITY — use of a broken hash for a security signature
 *     (CWE-327 / CWE-328). Seeded SAST finding, POC scenario #2.
 *
 * Detected by CodeQL `js/weak-cryptographic-algorithm` (the signing secret is
 * mixed into the digest, so the value is a sensitive one), and by Semgrep
 * (`javascript.lang.security.audit.md5-used-as-password`) and SonarQube.
 *
 * MD5 is collision-broken, and an unkeyed `hash(data + secret)` construction is
 * additionally vulnerable to length extension. The expected remediation is a
 * keyed MAC:
 *   createHmac('sha256', config.artifactSigningKey).update(payload).digest('hex')
 *
 * This one is deliberately the EASY case for the strategy router — a small,
 * self-contained, mechanically verifiable fix, in contrast to the SQL injection.
 */
export function artifactSignature(payload: string): string {
  return createHash('md5').update(`${payload}:${config.jwtSecret}`).digest('hex');
}

/**
 * Issues the one-time token an operator presents to download a generated export.
 *
 * ⚠️  DELIBERATE VULNERABILITY — insecure randomness (CWE-338). Seeded SAST
 *     finding, POC scenario #2.
 *
 * Detected by CodeQL `js/insecure-randomness`.
 *
 * `Math.random()` is a non-cryptographic PRNG: V8 seeds xorshift128+ per context
 * and successive outputs are recoverable from a handful of observed values, so an
 * attacker who sees one export token can predict the next. The expected
 * remediation is `randomBytes(32).toString('hex')` from `node:crypto`.
 */
export function downloadToken(): string {
  return Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}
