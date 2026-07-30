import { FormEvent, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, errorMessage } from '../api';
import { useAuth } from '../auth';
import { APP_NAME } from '../config';

const DEMO_LOGINS = [
  { email: 'ada@example.com', password: 'demo-pass-ada', role: 'admin' },
  { email: 'grace@example.com', password: 'demo-pass-grace', role: 'customer' },
  { email: 'alan@example.com', password: 'demo-pass-alan', role: 'customer' },
];

export function Login() {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('grace@example.com');
  const [password, setPassword] = useState('demo-pass-grace');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await api.login(email, password);
      setSession({ token: res.token, email });
      navigate('/');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="card">
        <h2>{APP_NAME}</h2>
        <p className="sub">Demo console — sign in with a seeded account.</p>
        <form onSubmit={submit}>
          <label>Email</label>
          <input value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" />
          <label>Password</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
          <button type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          {error && <div className="error">{error}</div>}
        </form>
        <p className="muted" style={{ marginTop: 18 }}>Seeded logins (demo only):</p>
        <table>
          <tbody>
            {DEMO_LOGINS.map((l) => (
              <tr key={l.email}>
                <td>
                  <button
                    className="ghost small"
                    style={{ marginTop: 0, padding: '3px 8px' }}
                    onClick={() => {
                      setEmail(l.email);
                      setPassword(l.password);
                    }}
                  >
                    use
                  </button>
                </td>
                <td>{l.email}</td>
                <td className="muted">{l.role}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
