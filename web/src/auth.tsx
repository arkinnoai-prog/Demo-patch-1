import { createContext, useContext, useMemo, useState, ReactNode } from 'react';

interface Session {
  token: string;
  email: string;
}

interface AuthContextValue {
  session: Session | null;
  setSession: (s: Session | null) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

// Demo note: the JWT is kept in localStorage for simplicity. That leaves it
// readable by any script on the page, so it is exactly what the seeded frontend
// XSS (pages/Transactions.tsx, pages/Receipts.tsx) can exfiltrate — the two
// findings compound. A hardened build would use an httpOnly cookie.
const STORAGE_KEY = 'baobao_session';

function load(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSessionState] = useState<Session | null>(load);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      setSession: (s) => {
        setSessionState(s);
        if (s) localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
        else localStorage.removeItem(STORAGE_KEY);
      },
      logout: () => {
        setSessionState(null);
        localStorage.removeItem(STORAGE_KEY);
      },
    }),
    [session],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
