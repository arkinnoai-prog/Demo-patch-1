import { FormEvent, useState } from 'react';
import { marked } from 'marked';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';

/**
 * ⚠️  TWO deliberate vulnerabilities on this page.
 *
 * 1. Backend path traversal (CWE-22) — the `file` box is sent verbatim to
 *    GET /api/receipts?file=. `../.env` escapes the receipts folder. This page
 *    demonstrates the seeded backend finding.
 *
 * 2. Frontend DOM XSS (CWE-79) — the receipt body is rendered through
 *    `marked` (pinned to the outdated 4.0.0, itself an SCA finding: CVE-2022-21680
 *    / CVE-2022-21681 ReDoS) and injected with `dangerouslySetInnerHTML`. marked
 *    does not sanitise, so embedded HTML/event-handler markup executes. Traversal +
 *    render compound: load a file whose content is attacker-controlled and it runs.
 *    Detected by CodeQL `js/xss` (axios response = source; marked.parse propagates
 *    it with no sanitiser set; dangerouslySetInnerHTML = sink).
 *
 * Expected frontend remediation: bump `marked`, and sanitise its output with
 * DOMPurify before rendering (or render as plain text).
 */
export function Receipts() {
  const { session } = useAuth();
  const [file, setFile] = useState('receipt-sample.txt');
  const [contents, setContents] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError('');
    setContents('');
    try {
      const res = await api.getReceipt(session.token, file);
      setContents(res.contents);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  // ⚠️ outdated marked (no sanitiser) + dangerouslySetInnerHTML = DOM XSS sink.
  const rendered = contents ? (marked.parse(contents) as string) : '';

  return (
    <main className="container">
      <div className="card">
        <h2>Receipt viewer</h2>
        <p className="sub">Fetches a stored receipt artifact and renders it.</p>
        <form onSubmit={load}>
          <label>File</label>
          <input value={file} onChange={(e) => setFile(e.target.value)} />
          <div className="row">
            <button type="submit" disabled={busy}>{busy ? 'Loading…' : 'Load receipt'}</button>
            <button type="button" className="ghost" onClick={() => setFile('shared/terms-2024.txt')}>
              Load shared/terms (nested — legit)
            </button>
            <button type="button" className="ghost" onClick={() => setFile('../.env')}>
              Load ../.env (traversal)
            </button>
          </div>
          {error && <div className="error">{error}</div>}
        </form>

        <div className="vuln-note">
          <strong>Seeded:</strong> the <code>file</code> box escapes the receipts folder (path
          traversal), and the content is rendered as unsanitised HTML via an outdated{' '}
          <code>marked</code> (DOM XSS).
        </div>

        {contents && (
          <>
            {/* ⚠️ DOM XSS sink */}
            <div className="rendered" dangerouslySetInnerHTML={{ __html: rendered }} />
            <details style={{ marginTop: 12 }}>
              <summary className="muted small">raw contents</summary>
              <pre>{contents}</pre>
            </details>
          </>
        )}
      </div>
    </main>
  );
}
