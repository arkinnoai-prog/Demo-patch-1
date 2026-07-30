import axios from 'axios';
import { config } from '../config';
import { logger } from '../logger';

export interface FraudCheckInput {
  customerId: string;
  amount: number;
  currency: string;
}

export interface FraudCheckResult {
  score: number; // 0..1
  decision: 'allow' | 'review' | 'deny';
  provider: string;
}

/**
 * ⚠️  DELIBERATE VULNERABILITY — hardcoded credential (CWE-798).
 *     Seeded finding for the SECRET-SCANNING channel (POC-PLAN §5 `scan.yml`).
 *
 * Detected by Gitleaks (`generic-api-key`), TruffleHog, and GitHub secret
 * scanning; CodeQL `js/hardcoded-credentials` also reports it. This is the only
 * seeded finding whose remediation channel is neither a version bump nor a code
 * fix — it is *rotate the credential, move it to Key Vault, then purge it from
 * git history*, which is a genuinely different path through the platform and a
 * genuinely different approval story (a secret in history is not fixed by
 * merging a PR).
 *
 * The value below is randomly generated and grants access to nothing.
 *
 * Expected remediation: read from `process.env.FRAUD_API_KEY`, sourced from a
 * Container Apps secret backed by Key Vault; fail fast at boot when absent; and
 * rotate the exposed value rather than only deleting the line.
 */
const FRAUD_API_KEY = 'fg_live_9c1f4b7ae25d40f8b3ea6d70c8951af2';

// axios 0.21.1 is deliberately outdated (SCA target: CVE-2021-3749 ReDoS and
// related SSRF advisories). The call path is real so the dependency is reachable.
export async function fraudCheck(input: FraudCheckInput): Promise<FraudCheckResult> {
  if (!config.fraudApiUrl) {
    // No external provider configured — deterministic local heuristic so the
    // API runs standalone in the demo.
    const score = Math.min(0.99, input.amount / 100_000);
    return {
      score: Number(score.toFixed(2)),
      decision: score > 0.9 ? 'review' : 'allow',
      provider: 'local-stub',
    };
  }
  try {
    const { data } = await axios.post<FraudCheckResult>(config.fraudApiUrl, input, {
      timeout: 4000,
      headers: { 'x-api-key': FRAUD_API_KEY },
    });
    return data;
  } catch (err) {
    logger.warn('fraud provider unreachable; failing to manual review', {
      err: (err as Error).message,
    });
    return { score: 0.5, decision: 'review', provider: 'unavailable' };
  }
}
