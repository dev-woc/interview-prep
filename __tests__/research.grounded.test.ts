/**
 * WAY-121 acceptance: the grounded (happy) path.
 *
 * This is the test that pins "sourced, not fabricated" for the case where search
 * actually returns something. The central assertion is that every fact's `text` is a
 * literal substring of the snippet of the source it cites — that is the anti-
 * fabrication proof, and it is asserted for every fact in every bucket.
 *
 * The provider is injected, so no test here touches the network.
 */

import { describe, it, expect, vi } from 'vitest';
import { researchCompanyRole } from '@/lib/research/research';
import type { SearchHit, SearchProvider } from '@/lib/research/search-provider';
import type { ResearchFact, ResearchResult } from '@/lib/research/types';

const COMPANY = 'Northwind Trading Company';
const ROLE = 'Logistics Analyst';

/**
 * Two fixed hits. `publishedDate` is deliberately null on both: the Wikipedia
 * provider never supplies a date, and a null date must be reported as unknown rather
 * than replaced with today's date.
 */
const HITS: SearchHit[] = [
  {
    title: 'Northwind Trading Company',
    url: 'https://example.com/northwind',
    snippet:
      '<span class="searchmatch">Northwind</span> Trading Company is a freight forwarding business that operates warehouses along the eastern seaboard.',
    publishedDate: null,
  },
  {
    title: 'Northwind grows again',
    url: 'https://news.example.org/northwind-growth',
    snippet:
      'Northwind Trading Company reported that its logistics analyst team expanded the port operations coverage this year.',
    publishedDate: null,
  },
];

function fixedProvider(): SearchProvider {
  // Same two hits for every query, so each bucket has the chance to populate.
  return { name: 'fake', search: vi.fn().mockResolvedValue(HITS) };
}

function allFacts(result: ResearchResult): ResearchFact[] {
  return [...result.whatTheyDo, ...result.recentInfo, ...result.roleFocus];
}

describe('researchCompanyRole — grounded results', () => {
  it('reports status ok with real https sources and no duplicate URLs', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());

    expect(result.status).toBe('ok');
    expect(result.sources.length).toBe(2);

    for (const source of result.sources) {
      expect(source.url).toMatch(/^https:\/\//);
      expect(source.url.length).toBeGreaterThan(0);
      expect(source.snippet.length).toBeGreaterThan(0);
    }

    const urls = result.sources.map((source) => source.url);
    expect(new Set(urls).size).toBe(urls.length);
  });

  it('proves every fact is a verbatim excerpt of the source it cites', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());

    const facts = allFacts(result);
    expect(facts.length).toBeGreaterThan(0);

    for (const fact of facts) {
      // The anti-fabrication assertion: the cited snippet literally contains the text.
      expect(result.sources[fact.sourceIndex].snippet).toContain(fact.text);
    }
  });

  it('keeps every sourceIndex a valid in-range integer', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());

    for (const fact of allFacts(result)) {
      expect(Number.isInteger(fact.sourceIndex)).toBe(true);
      expect(fact.sourceIndex).toBeGreaterThanOrEqual(0);
      expect(fact.sourceIndex).toBeLessThan(result.sources.length);
      expect(result.sources[fact.sourceIndex]).toBeDefined();
    }
  });

  it('leaves recentInfo empty when no hit has a publication date', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());

    // A null date is unknown — never filled in with today's date.
    expect(result.recentInfo).toEqual([]);
    expect(result.sources.every((source) => source.publishedDate === null)).toBe(true);
    expect(result.notes.join(' ')).toMatch(/publication date was unknown/i);
  });

  it('places dated news hits in recentInfo and keeps them verbatim', async () => {
    const dated: SearchHit = {
      title: 'Northwind Trading Company acquires rival',
      url: 'https://news.example.org/northwind-acquires',
      snippet:
        'Northwind Trading Company agreed to acquire a regional carrier, the company said in a statement.',
      publishedDate: '2026-11-02',
    };
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue([...HITS, dated]),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    expect(result.status).toBe('ok');
    expect(result.recentInfo.length).toBeGreaterThan(0);
    for (const fact of result.recentInfo) {
      expect(result.sources[fact.sourceIndex].snippet).toContain(fact.text);
      expect(result.sources[fact.sourceIndex].publishedDate).not.toBeNull();
    }
  });

  it('drops irrelevant hits instead of quoting them', async () => {
    const irrelevant: SearchHit = {
      title: 'Scale-down bioreactor',
      url: 'https://example.com/bioreactor',
      snippet: 'A scale-down bioreactor is used to study fermentation at laboratory scale.',
      publishedDate: null,
    };
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue([irrelevant]),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    // Nothing relevant survived the gate, so this is a no-info result, not a result
    // padded out with an unrelated page.
    expect(result.status).toBe('no_info');
    expect(result.sources).toEqual([]);
  });

  it('does not put the disambiguation page into the quoted evidence', async () => {
    const disambiguation: SearchHit = {
      title: 'Northwind',
      url: 'https://en.wikipedia.org/wiki/Northwind',
      snippet: 'Northwind may refer to:',
      publishedDate: null,
    };
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue([...HITS, disambiguation]),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    expect(result.status).toBe('ok');
    expect(result.sources.map((source) => source.url)).not.toContain(
      'https://en.wikipedia.org/wiki/Northwind',
    );
  });

  it('strips HTML tags out of the quoted excerpt', async () => {
    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());

    for (const fact of allFacts(result)) {
      expect(fact.text).not.toContain('<span');
      expect(fact.text).not.toContain('</span>');
      expect(fact.text).not.toContain('<');
    }
  });

  it('caps the source list at eight', async () => {
    const many: SearchHit[] = Array.from({ length: 12 }, (_unused, index) => ({
      title: `${COMPANY} page ${index}`,
      url: `https://example.com/northwind-${index}`,
      snippet: `${COMPANY} operates a distribution centre number ${index} serving the region.`,
      publishedDate: null,
    }));
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue(many),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    expect(result.status).toBe('ok');
    expect(result.sources.length).toBe(8);
    // Every retained fact still resolves to a retained source.
    for (const fact of allFacts(result)) {
      expect(result.sources[fact.sourceIndex]).toBeDefined();
      expect(result.sources[fact.sourceIndex].snippet).toContain(fact.text);
    }
  });

  it('truncates long excerpts on a word boundary and keeps them verbatim', async () => {
    const longSnippet = `${COMPANY} ${'consolidates freight capacity across regional hubs '.repeat(20)}`.trim();
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockResolvedValue([
        {
          title: COMPANY,
          url: 'https://example.com/northwind-long',
          snippet: longSnippet,
          publishedDate: null,
        },
      ]),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    const facts = allFacts(result);
    expect(facts.length).toBeGreaterThan(0);
    for (const fact of facts) {
      expect(fact.text.length).toBeLessThanOrEqual(300);
      // A truncation is still a literal substring of the snippet it came from.
      expect(result.sources[fact.sourceIndex].snippet).toContain(fact.text);
    }
  });

  it('still reports partial results when only some queries fail', async () => {
    let call = 0;
    const provider: SearchProvider = {
      name: 'fake',
      search: vi.fn().mockImplementation(async () => {
        call += 1;
        if (call === 2) throw new Error('[fake] search failed: HTTP 429');
        return HITS;
      }),
    };

    const result = await researchCompanyRole({ company: COMPANY, role: ROLE }, provider);

    // One query failing must not discard evidence the other two returned, and the
    // reader must be told that a query failed.
    expect(result.status).toBe('ok');
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.notes.join(' ')).toMatch(/failed for 1 of 3 queries/i);
  });
});
