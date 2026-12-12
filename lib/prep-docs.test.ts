import { describe, expect, it, vi } from 'vitest';
import type { Pool } from 'pg';
import {
  generateShareToken,
  getPrepDocByToken,
  insertPrepDoc,
  isValidShareToken,
} from '@/lib/prep-docs';
import { buildPrepDocContent } from '@/lib/prep-pipeline';
import type { SearchProvider } from '@/lib/research/search-provider';

function fakePool() {
  const query = vi.fn();
  return { query, pool: { query } as unknown as Pool };
}

/**
 * A real v2 document, built through the pipeline with an injected provider so this
 * test needs no network and no database. Built once and shared: it is immutable.
 */
const provider: SearchProvider = {
  name: 'fake',
  search: vi.fn().mockResolvedValue([
    {
      title: 'Acme',
      url: 'https://example.com/acme',
      snippet: 'Acme makes anvils and other heavy industrial goods.',
      publishedDate: null,
    },
  ]),
};

const content = await buildPrepDocContent(
  {
    resumeText:
      'Acme - Engineer\n- Cut build times by 40% by replacing the legacy bundler with a cached pipeline.',
    role: 'Engineer',
    company: 'Acme',
  },
  provider,
  new Date('2026-12-12T00:00:00.000Z'),
);

describe('isValidShareToken', () => {
  it('accepts a valid v4 UUID', () => {
    expect(isValidShareToken('3b241101-e2bb-4255-8caf-4136c566a962')).toBe(true);
    expect(isValidShareToken(generateShareToken())).toBe(true);
  });

  it.each([
    [undefined],
    [null],
    [123],
    [{}],
    [''],
    ['c232ab00-9414-11ec-b3c8-9f6bdeced846'], // v1
    ["' OR 1=1 --"],
    ["3b241101-e2bb-4255-8caf-4136c566a962'; DROP TABLE prep_docs;--"],
    ['3b241101-e2bb-4255-8caf-4136c566a96'],
  ])('rejects %j', (v) => {
    expect(isValidShareToken(v)).toBe(false);
  });
});

describe('insertPrepDoc', () => {
  it('returns id and shareToken and passes JSON as $2', async () => {
    const { query, pool } = fakePool();
    query.mockImplementation(async (_sql: string, params: string[]) => ({
      rows: [{ id: 'row-id', share_token: params[0] }],
    }));
    const res = await insertPrepDoc(content, pool);
    expect(res.id).toBe('row-id');
    expect(isValidShareToken(res.shareToken)).toBe(true);
    const [sql, params] = query.mock.calls[0];
    expect(sql).toContain('INSERT INTO prep_docs');
    expect(params[0]).toBe(res.shareToken);
    expect(params[1]).toBe(JSON.stringify(content));
  });

  it('retries once on 23505', async () => {
    const { query, pool } = fakePool();
    query
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { code: '23505' }))
      .mockResolvedValueOnce({ rows: [{ id: 'i', share_token: 't' }] });
    await expect(insertPrepDoc(content, pool)).resolves.toEqual({ id: 'i', shareToken: 't' });
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('throws on a second 23505', async () => {
    const { query, pool } = fakePool();
    query.mockRejectedValue(Object.assign(new Error('dup'), { code: '23505' }));
    await expect(insertPrepDoc(content, pool)).rejects.toThrow('dup');
    expect(query).toHaveBeenCalledTimes(2);
  });

  it('throws other errors without retrying', async () => {
    const { query, pool } = fakePool();
    query.mockRejectedValue(Object.assign(new Error('boom'), { code: '08006' }));
    await expect(insertPrepDoc(content, pool)).rejects.toThrow('boom');
    expect(query).toHaveBeenCalledTimes(1);
  });
});

describe('getPrepDocByToken', () => {
  const token = '3b241101-e2bb-4255-8caf-4136c566a962';

  it('returns null for an invalid token without querying', async () => {
    const { query, pool } = fakePool();
    expect(await getPrepDocByToken('nope', pool)).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('returns null when no row', async () => {
    const { query, pool } = fakePool();
    query.mockResolvedValue({ rows: [] });
    expect(await getPrepDocByToken(token, pool)).toBeNull();
    expect(query.mock.calls[0][1]).toEqual([token]);
  });

  it('returns null for malformed content', async () => {
    const { query, pool } = fakePool();
    query.mockResolvedValue({
      rows: [{ id: 'i', share_token: token, content: { bad: true }, created_at: new Date() }],
    });
    expect(await getPrepDocByToken(token, pool)).toBeNull();
  });

  it('maps a row to a PrepDocRow', async () => {
    const { query, pool } = fakePool();
    const createdAt = new Date('2026-01-01T00:00:00Z');
    query.mockResolvedValue({
      rows: [{ id: 'i', share_token: token, content, created_at: createdAt }],
    });
    expect(await getPrepDocByToken(token, pool)).toEqual({
      id: 'i',
      shareToken: token,
      content,
      createdAt,
    });
  });
});
