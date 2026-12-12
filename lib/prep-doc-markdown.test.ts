/**
 * WAY-124: the markdown serializer.
 *
 * `prepDocToMarkdown` is pure, so everything here is a straight string-in /
 * string-out assertion — no database, no network, no mocks. The fixtures are
 * hand-built rather than produced by the pipeline, because the interesting cases
 * (a `javascript:` URL, a title full of markdown syntax, an empty source list) are
 * ones a well-behaved pipeline would never emit but a stored row can still hold.
 *
 * Every fixture is obviously synthetic: `example.com` URLs, a fictional company,
 * placeholder resume lines. Nothing here is a real prep doc.
 */

import { describe, expect, it } from 'vitest';
import { prepDocToMarkdown } from '@/lib/prep-doc-markdown';
import type { PrepDocContent, PrepDocContentV1, PrepDocContentV2 } from '@/lib/prep-doc-content';
import type { ResearchFact, ResearchSource } from '@/lib/research/types';
import type { TalkingPointSet } from '@/lib/questions/types';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const SOURCES: ResearchSource[] = [
  {
    title: 'Northwind Trading Company',
    url: 'https://example.com/northwind',
    snippet: 'Northwind Trading Company is a freight forwarding business.',
    publishedDate: null,
  },
  {
    title: 'Northwind builds a tracking platform',
    url: 'https://news.example.org/northwind-platform',
    snippet: 'Northwind said it is building a shipment tracking platform.',
    publishedDate: '2026-10-14',
  },
];

/** A fact is a verbatim slice of the snippet it cites, as the pipeline guarantees. */
function fact(sourceIndex: number, text: string): ResearchFact {
  if (!SOURCES[sourceIndex].snippet.includes(text)) {
    throw new Error(`fixture error: "${text}" is not in source ${sourceIndex}`);
  }
  return { text, sourceIndex };
}

function v2(overrides: Partial<PrepDocContentV2> = {}): PrepDocContentV2 {
  return {
    version: 2,
    role: 'Logistics Analyst',
    company: 'Northwind Trading Company',
    generatedAt: '2026-12-12T09:30:00.000Z',
    research: {
      company: 'Northwind Trading Company',
      role: 'Logistics Analyst',
      status: 'ok',
      whatTheyDo: [fact(0, 'a freight forwarding business')],
      recentInfo: [fact(1, 'building a shipment tracking platform')],
      roleFocus: [],
      sources: SOURCES,
      queries: ['Northwind Trading Company company what they do'],
      notes: ['Extracted 2 verbatim excerpt(s) from 2 source(s).'],
    },
    questions: {
      company: 'Northwind Trading Company',
      role: 'Logistics Analyst',
      questions: [
        {
          category: 'behavioral',
          text: 'Tell me about a time you cut dwell time.',
          grounding: [
            {
              kind: 'resume',
              excerpt: 'Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model.',
            },
          ],
        },
        {
          category: 'technical',
          text: 'How would you own the inbound scheduling platform?',
          grounding: [
            {
              kind: 'research',
              excerpt: 'building a shipment tracking platform',
              sourceIndex: 1,
              url: 'https://news.example.org/northwind-platform',
            },
          ],
        },
        {
          category: 'company_fit',
          text: 'Why do you want to work here?',
          grounding: [],
        },
      ],
      notes: [],
    },
    talkingPoints: {
      sets: [
        {
          questionIndex: 0,
          category: 'behavioral',
          format: 'star',
          points: [
            { label: 'situation', text: 'At your current role.', grounding: [] },
            { label: 'action', text: 'You rebuilt the scheduling model.', grounding: [] },
          ],
        },
        {
          questionIndex: 1,
          category: 'technical',
          format: 'bullets',
          points: [{ label: null, text: 'Name the platform you would own.', grounding: [] }],
        },
      ],
      notes: [],
    },
    ...overrides,
  };
}

const V1: PrepDocContentV1 = {
  version: 1,
  role: 'Engineer',
  company: 'Acme',
  resumeExcerpt: 'Acme - Engineer',
  companyResearch: 'Acme makes anvils.',
  questions: ['Why Acme?'],
  talkingPoints: ['Mention the anvils.'],
};

// ---------------------------------------------------------------------------
// v2 — shape
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: v2', () => {
  const md = prepDocToMarkdown(v2());

  it('opens with the heading and a generated-at line', () => {
    expect(md.startsWith('# Interview prep: Logistics Analyst at Northwind Trading Company\n')).toBe(
      true,
    );
    expect(md).toContain('Generated 2026-12-12');
  });

  it('renders the research section with a citation per fact', () => {
    expect(md).toContain('## Company & role research');
    expect(md).toContain('### What they do');
    expect(md).toContain('a freight forwarding business [1]');
    expect(md).toContain('### Recent news');
    expect(md).toContain('building a shipment tracking platform [2]');
  });

  it('omits a research subsection that has no facts', () => {
    // `roleFocus` is empty in the fixture; there is nothing to say about it.
    expect(md).not.toContain('### Role focus');
  });

  it('groups questions by category in the PrepDocView order', () => {
    const behavioral = md.indexOf('### Behavioral');
    const technical = md.indexOf('### Technical');
    const companyFit = md.indexOf('### Company fit');
    expect(behavioral).toBeGreaterThan(-1);
    expect(technical).toBeGreaterThan(behavioral);
    expect(companyFit).toBeGreaterThan(technical);
    expect(md).toContain('## Questions');
  });

  it('labels a STAR point in bold and leaves a plain bullet unlabelled', () => {
    expect(md).toContain('**Situation:** At your current role.');
    expect(md).toContain('**Action:** You rebuilt the scheduling model.');
    expect(md).toContain('- Name the platform you would own.');
    expect(md).not.toContain('**null**');
  });

  it('quotes question evidence, marking a resume excerpt as such', () => {
    expect(md).toContain(
      '- From your resume: "Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model."',
    );
    expect(md).toContain('- "building a shipment tracking platform" [2]');
  });

  it('renders a question with no evidence and no points as just the question', () => {
    const question = md.slice(md.indexOf('Why do you want to work here?'));
    const nextSection = question.indexOf('## Sources');
    expect(question.slice(0, nextSection)).not.toContain('Talking points:');
  });

  it('renders research notes verbatim', () => {
    expect(md).toContain('Extracted 2 verbatim excerpt(s) from 2 source(s).');
  });

  it('renders a numbered sources list with url, snippet and published date', () => {
    expect(md).toContain('## Sources');
    expect(md).toContain('1. [Northwind Trading Company](https://example.com/northwind)');
    expect(md).toContain('2. [Northwind builds a tracking platform](https://news.example.org/northwind-platform)');
    expect(md).toContain('— Northwind Trading Company is a freight forwarding business.');
    expect(md).toContain('(2026-10-14)');
  });

  it('numbers the sources list from 1, in source order', () => {
    const sources = md.slice(md.indexOf('## Sources'));
    expect(sources.indexOf('1. [Northwind Trading Company]')).toBeLessThan(
      sources.indexOf('2. [Northwind builds a tracking platform]'),
    );
  });

  it('ends with exactly one newline', () => {
    expect(md.endsWith('\n')).toBe(true);
    expect(md.endsWith('\n\n')).toBe(false);
  });

  it('is pure: the same document serializes identically twice', () => {
    expect(prepDocToMarkdown(v2())).toBe(md);
  });

  it('does not mutate the document it was given', () => {
    const content = v2();
    const before = JSON.stringify(content);
    prepDocToMarkdown(content);
    expect(JSON.stringify(content)).toBe(before);
  });
});

// ---------------------------------------------------------------------------
// Citations
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: citation numbering', () => {
  it('is 1-based and follows the sources array, not the order facts appear', () => {
    const content = v2({
      research: {
        ...v2().research,
        // Cited out of order on purpose: source 1 first, then source 0.
        whatTheyDo: [fact(1, 'building a shipment tracking platform'), fact(0, 'a freight forwarding business')],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('building a shipment tracking platform [2]');
    expect(md).toContain('a freight forwarding business [1]');
  });

  it('renders an out-of-range index as-is, exactly as the HTML page does', () => {
    // `PrepDocView`'s `Citation` prints `sourceIndex + 1` with no range check, so
    // this does the same rather than silently dropping a citation the doc carries.
    const content = v2({
      research: {
        ...v2().research,
        whatTheyDo: [{ text: 'a fact with no source', sourceIndex: 99 }],
      },
    });
    expect(prepDocToMarkdown(content)).toContain('- a fact with no source [100]');
  });

  it('drops the marker rather than emitting a nonsensical one for a bad index', () => {
    const content = v2({
      research: {
        ...v2().research,
        whatTheyDo: [
          { text: 'negative index', sourceIndex: -1 },
          { text: 'fractional index', sourceIndex: 1.5 },
        ],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('- negative index\n');
    expect(md).toContain('- fractional index\n');
    expect(md).not.toContain('[0]');
    expect(md).not.toContain('[2.5]');
  });
});

// ---------------------------------------------------------------------------
// Escaping
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: escaping', () => {
  it('escapes markdown-significant characters in research-derived text', () => {
    const content = v2({
      research: {
        ...v2().research,
        whatTheyDo: [{ text: 'A *bold* claim with [brackets] and _underscores_', sourceIndex: 0 }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('A \\*bold\\* claim with \\[brackets\\] and \\_underscores\\_');
  });

  it('escapes a leading hash so it cannot become a heading', () => {
    const content = v2({
      questions: {
        ...v2().questions,
        questions: [{ category: 'behavioral', text: '# not a heading', grounding: [] }],
      },
      talkingPoints: { sets: [], notes: [] },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('1. \\# not a heading');
    expect(md).not.toContain('\n# not a heading');
  });

  it('escapes a hash only at line start', () => {
    const content = v2({
      questions: {
        ...v2().questions,
        questions: [{ category: 'behavioral', text: 'C# and .NET', grounding: [] }],
      },
      talkingPoints: { sets: [], notes: [] },
    });
    expect(prepDocToMarkdown(content)).toContain('1. C# and .NET');
  });

  it('collapses newlines inside a single-line field', () => {
    const content = v2({
      questions: {
        ...v2().questions,
        questions: [{ category: 'behavioral', text: 'line one\nline two\n\nline three', grounding: [] }],
      },
      talkingPoints: { sets: [], notes: [] },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('1. line one line two line three');
    expect(md).not.toContain('line one\nline two');
  });

  it('escapes a backslash once, without re-escaping what it introduces', () => {
    const content = v2({
      research: {
        ...v2().research,
        whatTheyDo: [{ text: 'a backslash \\ and a star *', sourceIndex: 0 }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('a backslash \\\\ and a star \\*');
  });

  it('escapes the role and company in the heading', () => {
    const md = prepDocToMarkdown(v2({ role: 'C* Engineer', company: '[Acme]' }));
    expect(md).toContain('# Interview prep: C\\* Engineer at \\[Acme\\]');
  });
});

// ---------------------------------------------------------------------------
// URL safety
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: link safety', () => {
  it('links an http(s) URL', () => {
    expect(prepDocToMarkdown(v2())).toContain('](https://example.com/northwind)');
  });

  it('never emits a link for a javascript: URL', () => {
    const content = v2({
      research: {
        ...v2().research,
        sources: [{ ...SOURCES[0], url: 'javascript:alert(1)' }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).not.toContain('](javascript:');
    expect(md).not.toContain('[javascript:');
    // The URL is still visible as inert text, so the reader can judge what was
    // stored. It is not bracket-wrapped, so no renderer can read it as a link.
    expect(md).toContain('1. Northwind Trading Company (javascript:alert(1))');
  });

  it('never emits a link for a data: URL', () => {
    const content = v2({
      research: {
        ...v2().research,
        sources: [{ ...SOURCES[0], url: 'data:text/html,<script>alert(1)</script>' }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).not.toContain('](data:');
    expect(md).not.toContain('<script>');
  });

  it('never emits a link for a relative or unparseable URL', () => {
    const content = v2({
      research: {
        ...v2().research,
        sources: [{ ...SOURCES[0], url: '/not-absolute' }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).not.toContain('](/not-absolute)');
    expect(md).toContain('/not-absolute');
  });

  it('escapes markdown syntax inside a source title', () => {
    const content = v2({
      research: {
        ...v2().research,
        sources: [{ ...SOURCES[0], title: 'Northwind [update] *2026*' }],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('[Northwind \\[update\\] \\*2026\\*](https://example.com/northwind)');
  });
});

// ---------------------------------------------------------------------------
// No sources
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: no sources', () => {
  it('says so in the same words the HTML page uses', () => {
    const content = v2({
      research: {
        ...v2().research,
        status: 'no_info',
        reason: 'no_results',
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
        sources: [],
      },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('## Sources');
    expect(md).toContain('No sources');
    expect(md).toContain('the research step found no verifiable public information');
  });

  it('gives the status and reason instead of facts, and never invents one', () => {
    const content = v2({
      research: {
        ...v2().research,
        status: 'no_info',
        reason: 'no_results',
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
        sources: [],
        notes: ['No reliable public information found.'],
      },
    });
    const md = prepDocToMarkdown(content);
    // The status and reason are escaped like any other doc-derived text, so an
    // underscore cannot open an emphasis run. Both render as written.
    expect(md).toContain('Research status: no\\_info (reason: no\\_results)');
    expect(md).toContain('No reliable public information found.');
    expect(md).not.toContain('### What they do');
    expect(md).not.toContain('freight forwarding');
  });

  it('gives the status for an ambiguous result', () => {
    const content = v2({
      research: {
        ...v2().research,
        status: 'ambiguous',
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
        sources: [],
      },
    });
    expect(prepDocToMarkdown(content)).toContain('Research status: ambiguous');
  });
});

// ---------------------------------------------------------------------------
// v1
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: v1', () => {
  const md = prepDocToMarkdown(V1);

  it('renders the heading and every legacy section', () => {
    expect(md).toContain('# Interview prep: Engineer at Acme');
    expect(md).toContain('## Company research');
    expect(md).toContain('Acme makes anvils.');
    expect(md).toContain('## Likely questions');
    expect(md).toContain('1. Why Acme?');
    expect(md).toContain('## Talking points');
    expect(md).toContain('- Mention the anvils.');
    expect(md).toContain('## Resume excerpt');
  });

  it('falls back to a message when there is no company research', () => {
    expect(prepDocToMarkdown({ ...V1, companyResearch: '   ' })).toContain(
      'No company research available.',
    );
  });

  it('renders no sources section, because v1 has no sources', () => {
    expect(md).not.toContain('## Sources');
  });

  it('escapes legacy free text', () => {
    expect(prepDocToMarkdown({ ...V1, company: 'A*B' })).toContain('at A\\*B');
  });
});

// ---------------------------------------------------------------------------
// Privacy
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: privacy', () => {
  it('writes only resume text the document already quotes as grounding', () => {
    const grounding =
      'Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model.';
    const md = prepDocToMarkdown(v2());

    // The one resume-derived string in the doc appears, and only as the quote it is.
    expect(md).toContain(grounding);
    expect(md.match(new RegExp(grounding.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))).toHaveLength(
      1,
    );

    // Nothing that is not in the document appears in the output.
    expect(md).not.toContain('alex.sample@example.invalid');
    expect(md).not.toContain('Alex Sample');
  });
});

// ---------------------------------------------------------------------------
// Robustness
// ---------------------------------------------------------------------------

describe('prepDocToMarkdown: robustness', () => {
  it('does not crash on a document with nothing in it', () => {
    const content = v2({
      role: '',
      company: '',
      research: {
        ...v2().research,
        status: 'no_info',
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
        sources: [],
        notes: [],
      },
      questions: { company: '', role: '', questions: [], notes: [] },
      talkingPoints: { sets: [], notes: [] },
    });
    const md = prepDocToMarkdown(content);
    expect(md).toContain('# Interview prep:  at ');
    expect(md).toContain('## Questions');
    expect(md).toContain('No sources');
  });

  it('falls back to the raw timestamp when generatedAt does not parse', () => {
    expect(prepDocToMarkdown(v2({ generatedAt: 'not-a-date' }))).toContain('Generated not-a-date');
  });

  it('ignores a talking-point set that does not line up with a question', () => {
    const sets: TalkingPointSet[] = [
      { questionIndex: 42, category: 'behavioral', format: 'bullets', points: [{ label: null, text: 'orphaned point', grounding: [] }] },
    ];
    const md = prepDocToMarkdown(v2({ talkingPoints: { sets, notes: [] } }));
    expect(md).not.toContain('orphaned point');
  });

  it('accepts either version through the union without narrowing at the call site', () => {
    const docs: PrepDocContent[] = [V1, v2()];
    for (const doc of docs) {
      expect(typeof prepDocToMarkdown(doc)).toBe('string');
    }
  });
});
