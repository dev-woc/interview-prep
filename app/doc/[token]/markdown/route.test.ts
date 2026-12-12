/**
 * WAY-124: `GET /doc/<token>/markdown`.
 *
 * `@/lib/prep-docs` is mocked, so no test here touches a database — the route's
 * only job is token -> markdown, and every branch of that is reachable from the
 * mock: a doc, a null, a throw, and (for a malformed token) a null that proves the
 * lookup was never asked to query.
 *
 * The serializer is *not* mocked. The 200 body is asserted against real markdown
 * produced by the real `prepDocToMarkdown`, so this test would catch the route
 * wiring the wrong function or the wrong content into the response.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getPrepDocByToken } = vi.hoisted(() => ({ getPrepDocByToken: vi.fn() }));

vi.mock('@/lib/prep-docs', () => ({ getPrepDocByToken }));

import { GET } from '@/app/doc/[token]/markdown/route';
import type { PrepDocContentV2 } from '@/lib/prep-doc-content';

const TOKEN = '3b241101-e2bb-4255-8caf-4136c566a962';
const UNKNOWN_TOKEN = '123e4567-e89b-42d3-a456-426614174000';

const CONTENT: PrepDocContentV2 = {
  version: 2,
  role: 'Logistics Analyst',
  company: 'Northwind Trading Company',
  generatedAt: '2026-12-12T09:30:00.000Z',
  research: {
    company: 'Northwind Trading Company',
    role: 'Logistics Analyst',
    status: 'ok',
    whatTheyDo: [
      {
        text: 'a freight forwarding business',
        sourceIndex: 0,
      },
    ],
    recentInfo: [],
    roleFocus: [],
    sources: [
      {
        title: 'Northwind Trading Company',
        url: 'https://example.com/northwind',
        snippet: 'Northwind Trading Company is a freight forwarding business.',
        publishedDate: null,
      },
    ],
    queries: ['Northwind Trading Company company what they do'],
    notes: ['Extracted 1 verbatim excerpt(s) from 1 source(s).'],
  },
  questions: {
    company: 'Northwind Trading Company',
    role: 'Logistics Analyst',
    questions: [
      { category: 'behavioral', text: 'Tell me about a time you cut dwell time.', grounding: [] },
    ],
    notes: [],
  },
  talkingPoints: {
    sets: [
      {
        questionIndex: 0,
        category: 'behavioral',
        format: 'star',
        points: [{ label: 'situation', text: 'At your current role.', grounding: [] }],
      },
    ],
    notes: [],
  },
};

function callGet(token: string): Promise<Response> {
  return GET(new Request(`http://localhost/doc/${token}/markdown`), {
    params: Promise.resolve({ token }),
  });
}

beforeEach(() => {
  getPrepDocByToken.mockReset();
});

describe('GET /doc/<token>/markdown', () => {
  it('returns 200 with markdown and the required headers', async () => {
    getPrepDocByToken.mockResolvedValue({
      id: 'row-1',
      shareToken: TOKEN,
      content: CONTENT,
      createdAt: new Date('2026-12-12T00:00:00.000Z'),
    });

    const response = await callGet(TOKEN);

    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('X-Robots-Tag')).toBe('noindex');
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');

    const body = await response.text();
    expect(body).toContain('# Interview prep: Logistics Analyst at Northwind Trading Company');
    expect(body).toContain('## Sources');
    expect(body).toContain('1. [Northwind Trading Company](https://example.com/northwind)');
  });

  it('serializes the document it was handed, not some other one', async () => {
    getPrepDocByToken.mockResolvedValue({
      id: 'row-1',
      shareToken: TOKEN,
      content: { ...CONTENT, role: 'Data Engineer' },
      createdAt: new Date(),
    });

    expect(await (await callGet(TOKEN)).text()).toContain('Interview prep: Data Engineer at');
  });

  it('looks the token up through the same call the HTML page uses', async () => {
    getPrepDocByToken.mockResolvedValue(null);
    await callGet(TOKEN);
    expect(getPrepDocByToken).toHaveBeenCalledWith(TOKEN);
    expect(getPrepDocByToken).toHaveBeenCalledTimes(1);
  });

  it('returns 404 for an unknown but well-formed token', async () => {
    getPrepDocByToken.mockResolvedValue(null);

    const response = await callGet(UNKNOWN_TOKEN);

    expect(response.status).toBe(404);
    expect(response.headers.get('Content-Type')).toContain('text/plain');
    expect(await response.text()).toBeTruthy();
  });

  it('returns 404 for a malformed token, without querying the database', async () => {
    // `getPrepDocByToken` returns null without a query for anything that is not a
    // UUID v4 — the real implementation is covered in lib/prep-docs.test.ts. What
    // matters here is that the route surfaces that as a 404 and not as a 200 or a
    // 500, so a bad token cannot be told apart from a token that never existed.
    getPrepDocByToken.mockResolvedValue(null);

    for (const token of ['not-a-uuid', "' OR 1=1 --", '']) {
      const response = await callGet(token);
      expect(response.status, `token ${JSON.stringify(token)}`).toBe(404);
      expect(await response.text()).toBeTruthy();
    }
  });

  it('returns 500 with a generic plain-text body when the lookup throws', async () => {
    getPrepDocByToken.mockRejectedValue(
      new Error('connect ECONNREFUSED 10.0.0.1:5432 postgres://user:hunter2@db/prep'),
    );

    const response = await callGet(TOKEN);

    expect(response.status).toBe(500);
    expect(response.headers.get('Content-Type')).toContain('text/plain');
    expect(await response.text()).toBe('Could not load prep doc.');
  });

  it('leaks no connection or environment detail in the 500 body', async () => {
    getPrepDocByToken.mockRejectedValue(
      new Error('DATABASE_URL (or POSTGRES_URL) is not set: postgres://user:pass@localhost:5432/db'),
    );

    const body = await (await callGet(TOKEN)).text();

    expect(body).not.toContain('DATABASE_URL');
    expect(body).not.toContain('postgres');
    expect(body).not.toContain('localhost');
    expect(body).not.toContain('Error');
    expect(body).not.toContain('at ');
  });

  it('never returns 200 when the lookup failed', async () => {
    getPrepDocByToken.mockRejectedValue(new Error('boom'));
    expect((await callGet(TOKEN)).status).not.toBe(200);
  });

  it('keeps the 500 body free of document content', async () => {
    getPrepDocByToken.mockRejectedValue(new Error('boom'));
    const body = await (await callGet(TOKEN)).text();
    expect(body).not.toContain('Northwind');
    expect(body).not.toContain('Logistics');
  });
});
