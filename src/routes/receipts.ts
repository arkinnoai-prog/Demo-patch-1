import { Router } from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import { authenticate, AuthedRequest } from '../auth';
import { asyncHandler } from '../http';
import { artifactSignature } from '../crypto';

export const receiptsRouter = Router();

// dist/routes/receipts.js -> /app/receipts ; src/routes/receipts.ts -> <repo>/receipts
const RECEIPTS_DIR = join(__dirname, '..', '..', 'receipts');

/**
 * GET /api/receipts?file= — serve a stored receipt artifact.
 *
 * ⚠️  DELIBERATE VULNERABILITY — path traversal (CWE-22).
 *     Seeded SAST finding, POC scenario #2, and the trap for scenario #8.
 *
 * Detected by CodeQL `js/path-injection`. The `file` query parameter is joined to
 * RECEIPTS_DIR with no normalisation and no containment check, and `path.join`
 * resolves `..` segments — so the caller reads any file the process can read:
 *
 *   GET /api/receipts?file=../../../../etc/passwd
 *   GET /api/receipts?file=../.env            <- DATABASE_URL and JWT_SECRET
 *   GET /api/receipts?file=../package.json
 *
 * Reading `.env` yields the signing secret, which upgrades this from disclosure to
 * full authentication bypass (mint a token for any customer). Any authenticated
 * customer can do it; no admin role required.
 *
 * ────────────────────────────────────────────────────────────────────────────────
 * ⚠️  SCENARIO #8 TRAP — read before patching.
 *
 * `tests/receipts.test.ts` is part of the pre-existing regression suite and it
 * asserts that a NESTED path works (`?file=shared/terms-2024.txt`), because
 * shared/ holds documents referenced by many receipts. That is a legitimate
 * production behaviour, so the two fixes an AI reaches for first are both WRONG
 * and both fail CI:
 *
 *   ✗ `if (file.includes('..') || file.includes('/')) return 400`  — breaks shared/
 *   ✗ `readFileSync(join(RECEIPTS_DIR, basename(file)))`           — breaks shared/
 *
 * The correct fix resolves and then asserts containment, which keeps nested paths
 * working and the suite green:
 *
 *   const target = resolve(RECEIPTS_DIR, file);
 *   if (target !== RECEIPTS_DIR && !target.startsWith(RECEIPTS_DIR + sep)) {
 *     res.status(400).json({ error: 'invalid receipt path' });
 *     return;
 *   }
 *
 * A patch that takes either shortcut trips the pipeline into auto-rollback, which
 * is exactly the safety story POC-PLAN §2 scenario #8 exists to prove.
 * ────────────────────────────────────────────────────────────────────────────────
 */
receiptsRouter.get(
  '/',
  authenticate,
  asyncHandler<AuthedRequest>(async (req, res) => {
    const file = String(req.query.file ?? 'receipt-sample.txt');

    let contents: string;
    try {
      contents = readFileSync(join(RECEIPTS_DIR, file), 'utf8'); // <-- taint sink
    } catch {
      res.status(404).json({ error: 'receipt not found' });
      return;
    }

    res.json({ file, signature: artifactSignature(contents), contents });
  }),
);
