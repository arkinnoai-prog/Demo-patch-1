import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';

/**
 * ⚠️  Demonstrates two backend findings that require the `admin` role:
 *   - OS command injection (CWE-78) via the export `label`
 *   - SSRF (CWE-918) via the provider probe `url`
 * Sign in as ada@example.com / demo-pass-ada to reach these. Non-admins get 403,
 * which is the UI proving the role gate is real (the weakness is that the admin
 * password is published — see VULNERABILITIES.md §4).
 */
const CMD_PAYLOAD = 'q3"; id > exports/pwned.txt; echo "';
const SSRF_PAYLOAD =
  'http://169.254.169.254/metadata/instance?api-version=2021-02-01';

export function Admin() {
  const { session } = useAuth();

  const [label, setLabel] = useState('q3-settlements');
  const [expStatus, setExpStatus] = useState('settled');
  const [expOut, setExpOut] = useState<unknown>(null);
  const [expErr, setExpErr] = useState('');
  const [expBusy, setExpBusy] = useState(false);

  const [url, setUrl] = useState('https://provider.example/health');
  const [probeOut, setProbeOut] = useState<unknown>(null);
  const [probeErr, setProbeErr] = useState('');
  const [probeBusy, setProbeBusy] = useState(false);

  async function runExport(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setExpBusy(true);
    setExpErr('');
    setExpOut(null);
    try {
      setExpOut(await api.createExport(session.token, label, expStatus));
    } catch (err) {
      setExpErr(errorMessage(err));
    } finally {
      setExpBusy(false);
    }
  }

  async function runProbe(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setProbeBusy(true);
    setProbeErr('');
    setProbeOut(null);
    try {
      setProbeOut(await api.probeProvider(session.token, url));
    } catch (err) {
      setProbeErr(errorMessage(err));
    } finally {
      setProbeBusy(false);
    }
  }

  return (
    <main className="container">
      <div className="card">
        <h2>Settlement export</h2>
        <p className="sub">Generates and compresses a settlement CSV (admin only).</p>
        <form onSubmit={runExport}>
          <label>Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)} />
          <label>Status</label>
          <select value={expStatus} onChange={(e) => setExpStatus(e.target.value)}>
            {['settled', 'declined', 'refunded', 'pending'].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <div className="row">
            <button type="submit" disabled={expBusy}>{expBusy ? 'Exporting…' : 'Generate export'}</button>
            <button type="button" className="ghost" onClick={() => setLabel(CMD_PAYLOAD)}>
              Load cmd-injection payload
            </button>
          </div>
          {expErr && <div className="error">{expErr}</div>}
        </form>
        <div className="vuln-note">
          <strong>Seeded:</strong> the <code>label</code> is interpolated into a shell command on
          the server (OS command injection → RCE).
        </div>
        {expOut != null && <pre>{JSON.stringify(expOut, null, 2)}</pre>}
      </div>

      <div className="card">
        <h2>Fraud-provider probe</h2>
        <p className="sub">Checks a candidate provider URL is reachable (admin only).</p>
        <form onSubmit={runProbe}>
          <label>URL</label>
          <input value={url} onChange={(e) => setUrl(e.target.value)} />
          <div className="row">
            <button type="submit" disabled={probeBusy}>{probeBusy ? 'Probing…' : 'Probe'}</button>
            <button type="button" className="ghost" onClick={() => setUrl(SSRF_PAYLOAD)}>
              Load SSRF payload (Azure metadata)
            </button>
          </div>
          {probeErr && <div className="error">{probeErr}</div>}
        </form>
        <div className="vuln-note">
          <strong>Seeded:</strong> the server fetches whatever <code>url</code> you supply and
          echoes the body back (SSRF → reaches internal / Azure metadata endpoints).
        </div>
        {probeOut != null && <pre>{JSON.stringify(probeOut, null, 2)}</pre>}
      </div>
    </main>
  );
}
