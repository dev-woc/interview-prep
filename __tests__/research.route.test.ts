/**
 * WAY-121 integration test: the no-info path survives the HTTP layer.
 *
 * The search provider module is mocked, so this test proves the route wiring end to
 * end without any network access — CI has no API keys and must stay hermetic.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const searchMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/research/search-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/research/search-provider')>();
  return {
    ...actual,
    // The route calls getSearchProvider(); hand it a provider that finds nothing.
    getSearchProvider: () => ({ name: 'fake', search: searchMock }),
  };
});

const { POST } = await import('@/app/api/research/route');

function postRequest(body: unknown): Request {
  return new Request('http://localhost/api/research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

beforeEach(() => {
  searchMock.mockReset();
  searchMock.mockResolvedValue([]);
});

describe('POST /api/research', () => {
  it('returns 200 with a no_info body and empty sources when nothing is found', async () => {
    const response = await POST(postRequest({ company: 'Zzyzx Nonexistent', role: 'Analyst' }));

    expect(response.status).toBe(200);
    const payload = (await response.json()) as Record<string, unknown>;

    expect(payload.status).toBe('no_info');
    expect(payload.reason).toBe('no_results');
    expect(payload.sources).toEqual([]);
    expect(payload.whatTheyDo).toEqual([]);
    expect(payload.recentInfo).toEqual([]);
    expect(payload.roleFocus).toEqual([]);
    expect(Array.isArray(payload.queries)).toBe(true);
    expect(payload.notes).not.toEqual([]);
  });

  it('returns 200 with a grounded body when the provider finds relevant hits', async () => {
    searchMock.mockResolvedValue([
      {
        title: 'Acme Industrial',
        url: 'https://example.com/acme',
        snippet: 'Acme Industrial is a manufacturer of industrial pumps.',
        publishedDate: null,
      },
    ]);

    const response = await POST(postRequest({ company: 'Acme Industrial', role: 'Engineer' }));

    expect(response.status).toBe(200);
    const payload = (await response.json()) as {
      status: string;
      sources: Array<{ url: string; snippet: string }>;
      whatTheyDo: Array<{ text: string; sourceIndex: number }>;
    };

    expect(payload.status).toBe('ok');
    expect(payload.sources.length).toBeGreaterThan(0);
    expect(payload.sources[0].url).toMatch(/^https:\/\//);
    for (const fact of payload.whatTheyDo) {
      expect(payload.sources[fact.sourceIndex].snippet).toContain(fact.text);
    }
  });

  it('returns 400 for a body missing the required fields', async () => {
    const response = await POST(postRequest({}));

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error?: string };
    expect(typeof payload.error).toBe('string');
    expect(payload.error).toBeTruthy();

    // Validation must short-circuit before any search happens.
    expect(searchMock).not.toHaveBeenCalled();
  });

  it('returns 400 for an empty or whitespace-only field', async () => {
    const response = await POST(postRequest({ company: '   ', role: 'Engineer' }));

    expect(response.status).toBe(400);
    expect(searchMock).not.toHaveBeenCalled();
  });

  it('returns 400 for a body that is not JSON', async () => {
    const response = await POST(postRequest('not json at all'));

    expect(response.status).toBe(400);
    const payload = (await response.json()) as { error?: string };
    expect(payload.error).toContain('JSON');
    expect(searchMock).not.toHaveBeenCalled();
  });
});
