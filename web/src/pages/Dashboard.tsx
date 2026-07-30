import { Link } from 'react-router-dom';

const SEEDED = [
  { sev: 'crit', title: 'SQL injection', where: 'Transactions → search', to: '/transactions', how: 'Type a tautology in the status box and read every customer’s rows.' },
  { sev: 'high', title: 'Reflected XSS', where: 'Transactions → query echo', to: '/transactions', how: 'The raw status is rendered as HTML above the results.' },
  { sev: 'high', title: 'Broken object-level auth (IDOR)', where: 'Payments → customerId', to: '/payments', how: 'Book a payment against another customer’s id.' },
  { sev: 'crit', title: 'Path traversal', where: 'Receipts → file', to: '/receipts', how: 'Escape the receipts folder and read ../.env.' },
  { sev: 'high', title: 'DOM XSS (via outdated marked)', where: 'Receipts → rendered markdown', to: '/receipts', how: 'Receipt HTML is rendered unsanitised.' },
  { sev: 'crit', title: 'OS command injection', where: 'Admin → export label', to: '/admin', how: 'Break out of the gzip shell command (admin only).' },
  { sev: 'high', title: 'SSRF', where: 'Admin → provider probe', to: '/admin', how: 'Point the probe at Azure metadata (admin only).' },
];

export function Dashboard() {
  return (
    <main className="container">
      <div className="card">
        <h2>Demo console</h2>
        <p className="sub">
          A deliberately vulnerable payments UI. Each panel below exercises a seeded finding
          against the live API — this is the “show them the vulnerabilities” surface. Full detail
          and the expected fixes are in <code>VULNERABILITIES.md</code>.
        </p>
        <div className="grid">
          {SEEDED.map((v) => (
            <Link key={v.title} to={v.to} className="tile" style={{ display: 'block' }}>
              <h3>
                <span className={`pill ${v.sev}`}>{v.sev === 'crit' ? 'critical' : 'high'}</span>{' '}
                {v.title}
              </h3>
              <p style={{ marginTop: 6 }}>{v.where}</p>
              <p style={{ marginTop: 6, color: '#b9c8de' }}>{v.how}</p>
            </Link>
          ))}
        </div>
      </div>
      <p className="muted">
        This frontend is itself a scannable target: it ships an outdated <code>axios</code> and{' '}
        <code>marked</code> (SCA), a hardcoded analytics key (secret scan), and the two XSS sinks
        above (SAST). See the frontend section of <code>VULNERABILITIES.md</code>.
      </p>
    </main>
  );
}
