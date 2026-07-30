import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import { ReactNode } from 'react';
import { useAuth } from './auth';
import { APP_NAME } from './config';
import { Login } from './pages/Login';
import { Dashboard } from './pages/Dashboard';
import { Transactions } from './pages/Transactions';
import { Payments } from './pages/Payments';
import { Receipts } from './pages/Receipts';
import { Admin } from './pages/Admin';

function RequireAuth({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  if (!session) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function TopBar() {
  const { session, logout } = useAuth();
  const navigate = useNavigate();
  if (!session) return null;
  return (
    <header className="topbar">
      <span className="brand">{APP_NAME}</span>
      <nav>
        <NavLink to="/" end>Dashboard</NavLink>
        <NavLink to="/transactions">Transactions</NavLink>
        <NavLink to="/payments">Payments</NavLink>
        <NavLink to="/receipts">Receipts</NavLink>
        <NavLink to="/admin">Admin</NavLink>
      </nav>
      <span className="spacer" />
      <span className="who">{session.email}</span>
      <button
        className="ghost"
        style={{ marginTop: 0 }}
        onClick={() => {
          logout();
          navigate('/login');
        }}
      >
        Sign out
      </button>
    </header>
  );
}

export function App() {
  return (
    <div className="app">
      <TopBar />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/" element={<RequireAuth><Dashboard /></RequireAuth>} />
        <Route path="/transactions" element={<RequireAuth><Transactions /></RequireAuth>} />
        <Route path="/payments" element={<RequireAuth><Payments /></RequireAuth>} />
        <Route path="/receipts" element={<RequireAuth><Receipts /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}
