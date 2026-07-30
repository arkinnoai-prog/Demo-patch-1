import axios from 'axios';
import { API_BASE } from './config';

// axios 0.21.1 is deliberately outdated here too (SCA target, frontend edition:
// CVE-2021-3749 ReDoS et al.). A dependency-bump PR is the remediation channel.
const http = axios.create({ baseURL: API_BASE });

export interface AuthResult {
  token: string;
  tokenType: string;
  expiresIn: string;
}

export interface Transaction {
  id: string;
  customer_id: string;
  amount: string | number;
  currency: string;
  status: string;
  created_at: string;
}

export interface TransactionSearchResponse {
  query: { status: string };
  count: number;
  data: Transaction[];
}

export interface Customer {
  id: string;
  email: string;
  full_name: string;
  role: string;
  created_at: string;
}

function authHeader(token: string) {
  return { headers: { authorization: `Bearer ${token}` } };
}

export const api = {
  async login(email: string, password: string): Promise<AuthResult> {
    const { data } = await http.post<AuthResult>('/api/auth/login', { email, password });
    return data;
  },

  async searchTransactions(token: string, status: string): Promise<TransactionSearchResponse> {
    // `status` is passed through verbatim — the query string is where the backend
    // SQL-injection lives, and the raw echo of `query.status` is where the
    // frontend reflected-XSS lives (see pages/Transactions.tsx).
    const { data } = await http.get<TransactionSearchResponse>('/api/transactions/search', {
      params: { status },
      ...authHeader(token),
    });
    return data;
  },

  async getCustomer(token: string, id: string): Promise<{ data: Customer }> {
    const { data } = await http.get<{ data: Customer }>(`/api/customers/${id}`, authHeader(token));
    return data;
  },

  async createPayment(
    token: string,
    body: { customerId: string; amount: number; currency: string },
  ): Promise<unknown> {
    const { data } = await http.post('/api/payments', body, authHeader(token));
    return data;
  },

  async getReceipt(token: string, file: string): Promise<{ file: string; contents: string }> {
    const { data } = await http.get<{ file: string; contents: string }>('/api/receipts', {
      params: { file },
      ...authHeader(token),
    });
    return data;
  },

  async createExport(token: string, label: string, status: string): Promise<unknown> {
    const { data } = await http.post('/api/admin/exports', { label, status }, authHeader(token));
    return data;
  },

  async probeProvider(token: string, url: string): Promise<unknown> {
    const { data } = await http.post(
      '/api/admin/fraud-provider/probe',
      { url },
      authHeader(token),
    );
    return data;
  },
};

export function errorMessage(err: unknown): string {
  if (axios.isAxiosError(err)) {
    return (err.response?.data as { error?: string })?.error ?? err.message;
  }
  return err instanceof Error ? err.message : String(err);
}
