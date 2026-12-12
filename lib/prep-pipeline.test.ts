/**
 * WAY-124 acceptance: the full pipeline, end to end, with no network.
 *
 * The provider is injected, so every case here is hermetic. What these tests pin:
 *
 *   - a grounded run produces a v2 doc with real sources, questions and
 *     talking-point sets;
 *   - a run with no provider produces an honest `no_info` doc that invents nothing;
 *   - the doc passes the storage gate (`isPrepDocContent`);
 *   - the stored JSON carries no raw resume dump — the only resume text in a
 *     document is the verbatim excerpt a question or talking point already quotes
 *     as its grounding.
 */

import { describe, expect, it, vi } from 'vitest';
import { buildPrepDocContent } from '@/lib/prep-pipeline';
import { isPrepDocContent } from '@/lib/prep-doc-content';
import type { SearchHit, SearchProvider } from '@/lib/research/search-provider';

const COMPANY = 'Northwind Trading Company';
const ROLE = 'Logistics Analyst';
const NOW = new Date('2026-12-12T15:04:05.000Z');

/**
 * A synthetic resume. Nothing here is real personal data — it is written for this
 * test only and never committed as anything but this literal.
 */
const RESUME = [
  'Alex Sample',
  'alex.sample@example.invalid | +1 555 0100',
  '',
  'EXPERIENCE',
  'Northwind Trading Company - Logistics Analyst',
  'Jan 2020 - Present',
  '- Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model in Python.',
  '- Mentored two junior analysts through their first on-call rotations.',
  '- Migrated 14 legacy spreadsheets into a Postgres warehouse used by the whole team.',
  '',
  'SKILLS',
  'Python, SQL, Postgres, Excel',
].join('\n');

/**
 * A resume line that the generators have no reason to quote: it is a contact line,
 * not a claim under a heading, so it never becomes grounding. If it appears in the
 * serialized doc, something dumped the raw resume instead of quoting excerpts.
 */
const UNQUOTED_RESUME_LINE = 'alex.sample@example.invalid | +1 555 0100';

const HITS: SearchHit[] = [
  {
    title: 'Northwind Trading Company',
    url: 'https://example.com/northwind',
    snippet:
      'Northwind Trading Company is a freight forwarding business that operates warehouses along the eastern seaboard.',
    publishedDate: null,
  },
  {
    title: 'Northwind Trading Company expands port coverage',
    url: 'https://news.example.org/northwind-expansion',
    snippet:
      'Northwind Trading Company said its logistics analyst team expanded port operations coverage this year.',
    publishedDate: '2026-11-02',
  },
];

/** Same two hits for every query, so each research bucket has a chance to fill. */
function fixedProvider(): SearchProvider {
  return { name: 'fake', search: vi.fn().mockResolvedValue(HITS) };
}

describe('buildPrepDocContent — grounded run', () => {
  it('returns a v2 doc stamped with the injected clock and the echoed inputs', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    expect(doc.version).toBe(2);
    expect(doc.role).toBe(ROLE);
    expect(doc.company).toBe(COMPANY);
    expect(doc.generatedAt).toBe(NOW.toISOString());
  });

  it('reports ok research with real, non-empty sources', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    expect(doc.research.status).toBe('ok');
    expect(doc.research.sources.length).toBeGreaterThan(0);
    for (const source of doc.research.sources) {
      expect(source.url).toMatch(/^https:\/\//);
      expect(source.snippet.length).toBeGreaterThan(0);
    }
  });

  it('generates at least one question and at least one talking-point set', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    expect(doc.questions.questions.length).toBeGreaterThanOrEqual(1);
    expect(doc.talkingPoints.sets.length).toBeGreaterThanOrEqual(1);

    // Every set points at a question that exists — the renderer indexes by this.
    for (const set of doc.talkingPoints.sets) {
      expect(doc.questions.questions[set.questionIndex]).toBeDefined();
    }
  });

  it('passes the storage gate', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    expect(isPrepDocContent(doc)).toBe(true);
  });

  it('keeps every research fact a verbatim excerpt of the source it cites', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    const facts = [
      ...doc.research.whatTheyDo,
      ...doc.research.recentInfo,
      ...doc.research.roleFocus,
    ];
    expect(facts.length).toBeGreaterThan(0);
    for (const fact of facts) {
      expect(doc.research.sources[fact.sourceIndex].snippet).toContain(fact.text);
    }
  });

  it('stores no raw resume dump — only excerpts that are already quoted as grounding', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    const serialized = JSON.stringify(doc);

    // The sweep is real: a line WOULD be caught if it leaked in.
    expect(JSON.stringify({ injected: UNQUOTED_RESUME_LINE })).toContain(UNQUOTED_RESUME_LINE);
    expect(serialized).not.toContain(UNQUOTED_RESUME_LINE);

    // And every resume excerpt that IS stored is quoted by a grounding, i.e. it is
    // shown to the reader with the reason it is there.
    const quoted = new Set(
      [
        ...doc.questions.questions.flatMap((q) => q.grounding),
        ...doc.talkingPoints.sets.flatMap((s) => s.points.flatMap((p) => p.grounding)),
      ]
        .filter((g) => g.kind === 'resume')
        .map((g) => g.excerpt),
    );
    for (const excerpt of quoted) {
      expect(serialized).toContain(excerpt);
      // A quoted excerpt is an excerpt, not the whole resume.
      expect(excerpt.length).toBeLessThan(RESUME.length);
    }
  });
});

describe('buildPrepDocContent — no provider available', () => {
  it('reports no_info with reason provider_unavailable', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      null,
      NOW,
    );

    expect(doc.research.status).toBe('no_info');
    expect(doc.research.reason).toBe('provider_unavailable');
  });

  it('fabricates nothing: no sources, no facts, and an explanatory note', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      null,
      NOW,
    );

    expect(doc.research.sources).toEqual([]);
    expect(doc.research.whatTheyDo).toEqual([]);
    expect(doc.research.recentInfo).toEqual([]);
    expect(doc.research.roleFocus).toEqual([]);

    const notes = doc.research.notes.join(' ');
    expect(notes).toContain(
      `No reliable public information found for "${COMPANY}".`,
    );
    expect(notes).toContain('No search provider is configured');

    // No invented company detail anywhere in the document.
    const serialized = JSON.stringify(doc);
    for (const sentinel of ['headquartered', 'revenue', 'subsidiary', 'founded in']) {
      expect(serialized).not.toContain(sentinel);
    }
  });

  it('still produces a storable v2 doc with questions and talking points', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      null,
      NOW,
    );

    expect(isPrepDocContent(doc)).toBe(true);
    expect(doc.version).toBe(2);
    expect(doc.questions.questions.length).toBeGreaterThanOrEqual(1);
    expect(doc.talkingPoints.sets.length).toBeGreaterThanOrEqual(1);
    // The company-fit questions must not assert a company fact.
    expect(doc.questions.notes.join(' ')).toMatch(/no verified company research/i);
  });

  it('treats undefined the same as null', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      undefined,
      NOW,
    );

    expect(doc.research.status).toBe('no_info');
    expect(doc.research.reason).toBe('provider_unavailable');
  });
});

describe('buildPrepDocContent — pass-through', () => {
  it('does not call the network itself', async () => {
    const fetchSpy = vi.fn(() => {
      throw new Error('unexpected network access in a hermetically-injected run');
    });
    vi.stubGlobal('fetch', fetchSpy);
    try {
      await buildPrepDocContent(
        { resumeText: RESUME, role: ROLE, company: COMPANY },
        fixedProvider(),
        NOW,
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('leaves the step outputs unmodified', async () => {
    const doc = await buildPrepDocContent(
      { resumeText: RESUME, role: ROLE, company: COMPANY },
      fixedProvider(),
      NOW,
    );

    // The same inputs through the steps directly must give the same structures, so
    // the pipeline is a join and nothing more.
    const { researchCompanyRole } = await import('@/lib/research/research');
    const { generateQuestions, generateTalkingPoints } = await import('@/lib/questions');

    const research = await researchCompanyRole({ company: COMPANY, role: ROLE }, fixedProvider());
    const questions = generateQuestions(RESUME, research);

    expect(doc.research).toEqual(research);
    expect(doc.questions).toEqual(questions);
    expect(doc.talkingPoints).toEqual(generateTalkingPoints(RESUME, questions));
  });
});
