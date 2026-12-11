import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { getPool } from '@/lib/db';
import { isPrepDocContent, type PrepDocContent } from '@/lib/prep-doc-content';

export type PrepDocRow = {
  id: string;
  shareToken: string;
  content: PrepDocContent;
  createdAt: Date;
};

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidShareToken(token: unknown): token is string {
  return typeof token === 'string' && UUID_V4_RE.test(token);
}

export function generateShareToken(): string {
  return randomUUID();
}

const INSERT_SQL =
  'INSERT INTO prep_docs (share_token, content) VALUES ($1, $2::jsonb) RETURNING id, share_token';

export async function insertPrepDoc(
  content: PrepDocContent,
  pool: Pool = getPool(),
): Promise<{ id: string; shareToken: string }> {
  const json = JSON.stringify(content);
  for (let attempt = 0; ; attempt++) {
    const token = generateShareToken();
    try {
      const res = await pool.query(INSERT_SQL, [token, json]);
      const row = res.rows[0];
      return { id: row.id, shareToken: row.share_token };
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === '23505' && attempt === 0) continue;
      throw err;
    }
  }
}

export async function getPrepDocByToken(
  token: string,
  pool?: Pool,
): Promise<PrepDocRow | null> {
  if (!isValidShareToken(token)) return null;
  const res = await (pool ?? getPool()).query(
    'SELECT id, share_token, content, created_at FROM prep_docs WHERE share_token = $1 LIMIT 1',
    [token],
  );
  const row = res.rows[0];
  if (!row || !isPrepDocContent(row.content)) return null;
  return {
    id: row.id,
    shareToken: row.share_token,
    content: row.content,
    createdAt: row.created_at,
  };
}
