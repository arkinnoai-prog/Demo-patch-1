import { FormEvent, useState } from 'react';
import { api, errorMessage, TransactionSearchResponse } from '../api';
import { useAuth } from '../auth';

/**
 * ⚠️  TWO deliberate vulnerabilities on this page.
 *
 * 1. Backend SQL injection (CWE-89) — the `status` box is sent verbatim to
 *    GET /api/transactions/search. A tautology dumps every customer's rows. This
 *    page is the UI that *demonstrates* the seeded backend finding.
 *
 * 2. Frontend reflected XSS (CWE-79) — the caller-supplied `status` that the API
 *    echoes back in `query.status` is rendered with `dangerouslySetInnerHTML`
 *    below, so a payload like `<img src=x onerror=alert(document.cookie)>` in the
 *    status box executes in the page. Detected by CodeQL `js/xss` (the API
 *    response is the taint source, dangerouslySetInnerHTML the sink).
 *
 * Expected frontend remediation: render the echo as text (`{resp.query.status}`),
 * never via dangerouslySetInnerHTML.
 */
const SQLI_PAYLOAD = "settled' OR '1'='1";
const XSS_PAYLOAD = '<img src=x onerror="alert(document.title)">';

export function Transactions() {
  const { session } = useAuth();
  const [status, setStatus] = useState('settled');
  const [resp, setResp] = useState<TransactionSearchResponse | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError('');
    try {
      setResp(await api.searchTransactions(session.token, status));
    } catch (err) {
      setError(errorMessage(err));
      setResp(null);
    } finally {
      setBusy(false);
    }
  }

  const distinctCustomers = resp ? new Set(resp.data.map((r) => r.customer_id)).size : 0;

  return (
    <main className="container">
      <div className="card">
        <h2>Transaction search</h2>
        <p className="sub">Lists your transactions filtered by status.</p>
        <form onSubmit={search}>
          <label>Status</label>
          <input value={status} onChange={(e) => setStatus(e.target.value)} />
          <div className="row">
            <button type="submit" disabled={busy}>{busy ? 'Searching…' : 'Search'}</button>
            <button type="button" className="ghost" onClick={() => setStatus(SQLI_PAYLOAD)}>
              Load SQLi payload
            </button>
            <button type="button" className="ghost" onClick={() => setStatus(XSS_PAYLOAD)}>
              Load XSS payload
            </button>
          </div>
          {error && <div className="error">{error}</div>}
        </form>

        <div className="vuln-note">
          <strong>Seeded:</strong> the <code>status</code> box feeds the backend SQL-injection
          sink, and the echoed value below is rendered as raw HTML (reflected XSS).
        </div>

        {resp && (
          <>
            {/* ⚠️ reflected XSS sink — deliberately renders the echoed status as HTML */}
            <p
              className="rendered"
              dangerouslySetInnerHTML={{ __html: `Results for status: ${resp.query.status}` }}
            />
            <p className="muted small">
              {resp.count} row(s) across <strong>{distinctCustomers}</strong> distinct customer(s).
              {distinctCustomers > 1 && ' — scope broken: you are seeing other customers’ data.'}
            </p>
            <table>
              <thead>
                <tr>
                  <th>customer_id</th>
                  <th>amount</th>
                  <th>currency</th>
                  <th>status</th>
                  <th>created_at</th>
                </tr>
              </thead>
              <tbody>
                {resp.data.map((t) => (
                  <tr key={t.id}>
                    <td className="small">{t.customer_id}</td>
                    <td>{t.amount}</td>
                    <td>{t.currency}</td>
                    <td>{t.status}</td>
                    <td className="small">{t.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </main>
  );
}
