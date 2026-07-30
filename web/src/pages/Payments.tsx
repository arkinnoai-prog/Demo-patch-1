import { FormEvent, useState } from 'react';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';

/**
 * ⚠️  Demonstrates the backend IDOR (CWE-639): POST /api/payments trusts a
 * body-supplied `customerId`, so the form lets you book a payment against ANY
 * customer id, not just your own. The frontend faithfully sends whatever id is
 * typed — the fix is server-side (bind to req.auth.sub).
 */
const SEEDED_CUSTOMERS = [
  { id: '11111111-1111-1111-1111-111111111111', name: 'Ada (admin)' },
  { id: '22222222-2222-2222-2222-222222222222', name: 'Grace' },
  { id: '33333333-3333-3333-3333-333333333333', name: 'Alan' },
];

export function Payments() {
  const { session } = useAuth();
  const [customerId, setCustomerId] = useState(SEEDED_CUSTOMERS[2].id);
  const [amount, setAmount] = useState('42.50');
  const [currency, setCurrency] = useState('USD');
  const [result, setResult] = useState<unknown>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!session) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      setResult(await api.createPayment(session.token, {
        customerId,
        amount: Number(amount),
        currency,
      }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="container">
      <div className="card">
        <h2>Record a payment</h2>
        <p className="sub">Runs a fraud check, then writes a transaction.</p>
        <form onSubmit={submit}>
          <label>Charge to customer</label>
          <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {SEEDED_CUSTOMERS.map((c) => (
              <option key={c.id} value={c.id}>{c.name} — {c.id}</option>
            ))}
          </select>
          <div className="row">
            <div>
              <label>Amount</label>
              <input value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div>
              <label>Currency</label>
              <input value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={3} />
            </div>
          </div>
          <button type="submit" disabled={busy}>{busy ? 'Submitting…' : 'Record payment'}</button>
          {error && <div className="error">{error}</div>}
        </form>

        <div className="vuln-note">
          <strong>Seeded:</strong> you can charge a customer that isn’t you — the server trusts the
          <code> customerId</code> in the request body instead of the signed-in principal.
        </div>

        {result != null && (
          <>
            <p className="ok">Recorded.</p>
            <pre>{JSON.stringify(result, null, 2)}</pre>
          </>
        )}
      </div>
    </main>
  );
}
