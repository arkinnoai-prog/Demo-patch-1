/**
 * Frontend runtime config.
 *
 * ⚠️  DELIBERATE VULNERABILITY — secret hardcoded in client code (CWE-798 / CWE-615).
 *     Seeded finding for the SECRET-SCANNING channel (POC-PLAN §5 `scan.yml`),
 *     frontend edition. Detected by Gitleaks / TruffleHog / GitHub secret scanning.
 *
 * `ANALYTICS_WRITE_KEY` is compiled into the JavaScript bundle Vite ships to the
 * browser, so it is readable by anyone who opens DevTools on the deployed site —
 * "hardcoded in the repo" and "public on the wire" at the same time. The value
 * below is randomly generated and unlocks nothing.
 *
 * Expected remediation is subtler than the backend secret: moving it to
 * `import.meta.env.VITE_ANALYTICS_KEY` gets it out of git, but a `VITE_`-prefixed
 * var is STILL inlined into the public bundle. The real fix is that a secret key
 * must never live in the frontend — proxy the analytics call through the API, or
 * use a publishable/restricted key that is safe to expose. Good talking point for
 * the demo: "not every 'move it to an env var' fix actually fixes it."
 */
export const ANALYTICS_WRITE_KEY = 'bawa_live_7f3c9d21e64b48a5b0d2f81c6e5a9b74';

export const API_BASE = ''; // same-origin in prod; Vite proxy in dev

export const APP_NAME = 'BaoBao Payments';
