import { Pool } from 'pg';

declare global {
  var __prepDocsPool: Pool | undefined;
}

export function getConnectionString(
  env: Record<string, string | undefined> = process.env,
): string {
  const url = env.DATABASE_URL ?? env.POSTGRES_URL;
  if (!url) {
    throw new Error('DATABASE_URL (or POSTGRES_URL) is not set');
  }
  return url;
}

export function getPool(): Pool {
  if (!globalThis.__prepDocsPool) {
    globalThis.__prepDocsPool = new Pool({
      connectionString: getConnectionString(),
      max: 5,
    });
  }
  return globalThis.__prepDocsPool;
}
