import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import { getConnectionString } from '@/lib/db';
import { buildPlaceholderContent } from '@/lib/prep-doc-content';
import {
  generateShareToken,
  getPrepDocByToken,
  insertPrepDoc,
  isValidShareToken,
} from '@/lib/prep-docs';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const content = buildPlaceholderContent({
  role: 'Engineer',
  company: 'Acme',
  resumeExcerpt: 'Did things.',
});

function mockPool() {
  const query = vi.fn();
  return { pool: { query } as unknown as Pool, query };
}

describe('generateShareToken', () => {
  it('returns valid, unique, non-sequential tokens', () => {
    const t = generateShareToken();
    expect(t).toMatch(UUID_RE);
    expect(isValidShareToken(t)).toBe(true);
    const tokens = Array.from({ length: 1000 }, () => generateShareToken());
    expect(new Set(tokens).size).toBe(1000);
    const a = generateShareToken();
    const b = generateShareToken();
    const na = BigInt('0x' + a.replace(/-/g, ''));
    const nb = BigInt('0x' + b.replace(/-/g, ''));
    expect(nb - na).not.toBe(1n);
    expect(tokens.some((x) => /^\d+$/.test(x))).toBe(false);
  });
});

describe('insertPrepDoc', () => {
  it('issues one parameterized INSERT', async () => {
    const { pool, query } = mockPool();
    query.mockImplementation(async (_sql: string, params: string[]) => ({
      rows: [{ id: 'id-1', share_token: params[0] }],
    }));
    const res = await insertPrepDoc(content, pool);
    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('INSERT INTO prep_docs');
    expect(params[0]).toMatch(UUID_RE);
    expect(JSON.parse(params[1])).toEqual(content);
    expect(res.shareToken).toBe(params[0]);
    expect(res.id).toBe('id-1');
  });

  it('retries once with a fresh token on unique violation', async () => {
    const { pool, query } = mockPool();
    query
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }))
      .mockImplementationOnce(async (_s: string, p: string[]) => ({
        rows: [{ id: 'id-2', share_token: p[0] }],
      }));
    const res = await insertPrepDoc(content, pool);
    expect(query).toHaveBeenCalledTimes(2);
    expect(query.mock.calls[0][1][0]).not.toBe(query.mock.calls[1][1][0]);
    expect(res.shareToken).toBe(query.mock.calls[1][1][0]);
  });

  it('rethrows other errors', async () => {
    const { pool, query } = mockPool();
    query.mockRejectedValue(new Error('boom'));
    await expect(insertPrepDoc(content, pool)).rejects.toThrow('boom');
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('getPrepDocByToken', () => {
  it('maps a row', async () => {
    const { pool, query } = mockPool();
    const token = generateShareToken();
    const createdAt = new Date();
    query.mockResolvedValue({
      rows: [{ id: 'x', share_token: token, content, created_at: createdAt }],
    });
    expect(await getPrepDocByToken(token, pool)).toEqual({
      id: 'x',
      shareToken: token,
      content,
      createdAt,
    });
    expect(query.mock.calls[0][1]).toEqual([token]);
  });

  it('returns null for unknown token', async () => {
    const { pool, query } = mockPool();
    query.mockResolvedValue({ rows: [] });
    expect(await getPrepDocByToken(generateShareToken(), pool)).toBeNull();
  });

  it('returns null for invalid stored content', async () => {
    const { pool, query } = mockPool();
    query.mockResolvedValue({
      rows: [
        { id: 'x', share_token: 't', content: { version: 2 }, created_at: new Date() },
      ],
    });
    expect(await getPrepDocByToken(generateShareToken(), pool)).toBeNull();
  });

  it.each(['1', "x' OR 1=1"])('rejects malformed token %s without querying', async (t) => {
    const { pool, query } = mockPool();
    expect(await getPrepDocByToken(t, pool)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });
});

describe('getConnectionString', () => {
  const a = 'postgres://user:pass@localhost:5432/test';
  const b = 'postgres://user:pass@localhost:5432/other';
  it('prefers DATABASE_URL', () => {
    expect(getConnectionString({ DATABASE_URL: a, POSTGRES_URL: b })).toBe(a);
  });
  it('falls back to POSTGRES_URL', () => {
    expect(getConnectionString({ POSTGRES_URL: b })).toBe(b);
  });
  it('throws when missing', () => {
    expect(() => getConnectionString({})).toThrow(
      'DATABASE_URL (or POSTGRES_URL) is not set',
    );
  });
});
