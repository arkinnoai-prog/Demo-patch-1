import 'dotenv/config';
import { merge } from 'lodash';

export interface AppConfig {
  port: number;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  fraudApiUrl: string | null;
  logLevel: string;
  env: string;
}

const defaults: AppConfig = {
  port: 3000,
  databaseUrl: 'postgres://baobao:baobao@localhost:5432/payments',
  jwtSecret: 'dev-only-insecure-secret',
  jwtExpiresIn: '1h',
  fraudApiUrl: null,
  logLevel: 'info',
  env: 'development',
};

const fromEnv: Partial<AppConfig> = {
  port: process.env.PORT ? Number(process.env.PORT) : undefined,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN,
  fraudApiUrl: process.env.FRAUD_API_URL || null,
  logLevel: process.env.LOG_LEVEL,
  env: process.env.NODE_ENV,
};

// lodash.merge is used deliberately so the pinned lodash 4.17.15 dependency is
// genuinely reachable (SCA target: CVE-2020-8203 / CVE-2021-23337).
export const config: AppConfig = merge({}, defaults, pickDefined(fromEnv));

function pickDefined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(obj).filter(([, value]) => value !== undefined),
  ) as Partial<T>;
}
