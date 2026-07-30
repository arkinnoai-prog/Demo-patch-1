/**
 * Seed / reset helper.
 *   npm run seed            # apply schema + seed data
 *   npm run seed -- --reset # drop tables first, then re-apply (repeatable demos)
 *
 * Uses minimist for arg parsing (SCA target: minimist 1.2.5 → CVE-2021-44906).
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import parseArgs from 'minimist';
import { Pool } from 'pg';
import 'dotenv/config';

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2), { boolean: ['reset'] });
  const pool = new Pool({
    connectionString:
      process.env.DATABASE_URL ?? 'postgres://baobao:baobao@localhost:5432/payments',
  });

  const schema = readFileSync(join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  const seed = readFileSync(join(__dirname, '..', 'db', 'seed.sql'), 'utf8');

  if (args.reset) {
    await pool.query('DROP TABLE IF EXISTS transactions, payment_methods, customers CASCADE');
  }
  await pool.query(schema);
  await pool.query(seed);
  console.log(JSON.stringify({ msg: 'seed complete', reset: Boolean(args.reset) }));
  await pool.end();
}

main().catch((err) => {
  console.error(JSON.stringify({ msg: 'seed failed', err: (err as Error).message }));
  process.exit(1);
});
