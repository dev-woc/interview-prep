/**
 * WAY-121 acceptance: the "no reliable information" path.
 *
 * This is the test that pins the PRD's no-fabrication rule. A provider that returns
 * nothing must produce a `no_info` result with no sources, no facts, and an explicit
 * note — and the serialized result must not contain any company detail that the
 * provider never returned.
 *
 * The provider is injected, so no test here touches the network.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { researchCompanyRole } from '@/lib/research/research';
import type { SearchProvider, SearchHit } from '@/lib/research/search-provider';

const COMPANY = 'Zzyzx Qq Nonexistent Holdings Wxyzzy LLC';
const ROLE = 'Systems Engineer';

/**
 * Tokens the fake provider NEVER returns. If any of these appear in the serialized
 * result, something invented a company detail out of thin air.
 */
const SENTINELS = [
  'Aerospace',
  'manufactures',
  'headquartered',
  'revenue',
  'subsidiary',
  'Series B',
  'Fortune 500',
  'founded in',
];

function emptyProvider(): SearchProvider {
  return { name: 'fake', search: vi.fn().mockResolvedValue([]) };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('researchCompanyRole — no info found', () => {
  it('returns status no_info with reason no_results and no sources or facts', async () => {
    const provider = emptyProvider();
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    expect(result.status).toBe('no_info');
    expect(result.reason).toBe('no_results');

    expect(result.sources).toEqual([]);
    expect(result.whatTheyDo).toEqual([]);
    expect(result.recentInfo).toEqual([]);
    expect(result.roleFocus).toEqual([]);

    // The queries that were actually attempted are reported, so a reviewer can see
    // that the step really did search rather than giving up.
    expect(result.queries.length).toBeGreaterThan(0);
    expect(result.queries.length).toBe(3);
    expect(result.queries).toContain(`${COMPANY} company what they do`);

    // The mandated no-info sentence, with the company name interpolated.
    const notes = result.notes.join(' ');
    expect(notes).toContain(
      `No reliable public information found for "${COMPANY}". No company or role details are included because none could be verified from search results.`,
    );
    expect(result.notes.length).toBeGreaterThan(0);
  });

  it('contains no invented company detail anywhere in the serialized result', async () => {
    const provider = emptyProvider();
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    // No-fabrication sweep: the fake returned nothing, so no company claim may exist.
    const serialized = JSON.stringify(result);
    for (const sentinel of SENTINELS) {
      expect(serialized).not.toContain(sentinel);
    }

    // Sanity-check the sweep itself: a sentinel WOULD be caught if it leaked in.
    expect(JSON.stringify({ injected: SENTINELS[0] })).toContain(SENTINELS[0]);

    // The only company-derived strings are the echoed input and the note that names it.
    expect(result.company).toBe(COMPANY);
    expect(result.role).toBe(ROLE);
  });

  it('reports search_failed (not no_results) when the provider throws', async () => {
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockRejectedValue(new Error('[fake] search failed: network error or timeout')),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    expect(result.status).toBe('no_info');
    // A failed search is NOT the same claim as "no such company exists".
    expect(result.reason).toBe('search_failed');
    expect(result.sources).toEqual([]);
    expect(result.whatTheyDo).toEqual([]);
    const notes = result.notes.join(' ');
    expect(notes).toContain('failed');
    expect(notes).toContain('not a claim that the company has no public information');

    // Even on failure, the attempted queries are still reported.
    expect(result.queries.length).toBe(3);
  });

  it('reports provider_unavailable when no provider is configured', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, null);

    expect(result.status).toBe('no_info');
    expect(result.reason).toBe('provider_unavailable');
    expect(result.sources).toEqual([]);
    expect(result.notes.join(' ')).toContain('No search provider is configured');
  });

  it('performs no network I/O: the global fetch is never called', async () => {
    // CI has no API keys, so a test that reached for the network would be a bug. This
    // stubs the global fetch and fails loudly if any code path in the step calls it.
    const fetchSpy = vi.fn(() => {
      throw new Error('unexpected network access during a hermetically-injected research run');
    });
    vi.stubGlobal('fetch', fetchSpy);

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, emptyProvider());

    expect(result.status).toBe('no_info');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('returns status ambiguous (not a company description) for a disambiguation page', async () => {
    // The live Wikipedia summary for the company "STR" returns exactly this shape.
    const disambiguation: SearchHit = {
      title: 'STR',
      url: 'https://en.wikipedia.org/wiki/STR',
      snippet: 'STR, StR, Str or str may refer to:',
      publishedDate: null,
    };
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue([disambiguation]),
    };

    const result = await researchCompanyRole({ company: 'STR', role: 'Systems Engineer' }, provider);

    expect(result.status).toBe('ambiguous');
    // It must NOT claim to know what the company does.
    expect(result.whatTheyDo).toEqual([]);
    expect(result.sources).toEqual([]);
    const notes = result.notes.join(' ');
    expect(notes).toMatch(/disambiguation/i);
    expect(notes).toContain('STR');
    // And it must not quote the disambiguation boilerplate as a company fact.
    expect(JSON.stringify(result)).not.toContain('may refer to');
  });
});
