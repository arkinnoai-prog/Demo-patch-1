import { ANALYTICS_WRITE_KEY } from './config';

/**
 * Initialises the (stub) analytics client.
 *
 * ⚠️  This deliberately pushes the hardcoded write key into the browser at
 * runtime so it is genuinely present in the shipped bundle, not just in source —
 * that is the point of the seeded finding in VULNERABILITIES.md §11. A real
 * integration would send events to a provider authenticated with this key.
 */
export function initAnalytics(): void {
  (window as unknown as Record<string, unknown>).__analyticsKey = ANALYTICS_WRITE_KEY;
}
