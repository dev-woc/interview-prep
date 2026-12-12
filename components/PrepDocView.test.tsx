/**
 * Tests for the `/doc/<token>` renderer (WAY-124).
 *
 * `renderToStaticMarkup` in a node environment: no DOM, no jsdom. These assert on
 * the HTML string, which is the right level here because the contract is about
 * markup that has to survive React's escaping and about hrefs that must NOT be
 * emitted for unsafe URLs.
 *
 * Fixtures are obviously synthetic (company "Acme", "https://example.com/acme").
 * Nothing here is a real prep doc and nothing is copied from the pipeline's own
 * test fixtures.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrepDocView } from '@/components/PrepDocView';
import type { PrepDocRow } from '@/lib/prep-docs';

// ---------------------------------------------------------------------------
// v1 fixture (legacy shape)
// ---------------------------------------------------------------------------

function makeDoc(over: Record<string, unknown> = {}): PrepDocRow {
  return {
    id: '1',
    shareToken: 't',
    createdAt: new Date('2026-03-04T10:00:00Z'),
    content: {
      version: 1,
      role: 'Engineer',
      company: 'Acme',
      resumeExcerpt: 'Built things',
      companyResearch: 'Acme makes anvils',
      questions: ['Why Acme?', 'Tell me about yourself'],
      talkingPoints: ['Shipped X', 'Led Y'],
      ...over,
    },
  } as PrepDocRow;
}

// ---------------------------------------------------------------------------
// v2 fixture (full pipeline output)
// ---------------------------------------------------------------------------

const SOURCE_ONE = {
  title: 'Acme company page',
  url: 'https://example.com/acme',
  snippet: 'Acme builds anvils for cartoon coyotes.',
  publishedDate: '2026-01-02',
};

const SOURCE_TWO = {
  title: 'Acme in the news',
  url: 'https://news.example.com/acme-raises',
  snippet: 'Acme raised a round to expand anvil production.',
  publishedDate: null,
};

type V2Over = {
  research?: Record<string, unknown>;
  questions?: Record<string, unknown>;
  talkingPoints?: Record<string, unknown>;
  role?: string;
  company?: string;
};

/** A complete, well-formed v2 doc. Every field the renderer reads is present. */
function makeV2Doc(over: V2Over = {}): PrepDocRow {
  return {
    id: '2',
    shareToken: 't2',
    createdAt: new Date('2026-03-04T10:00:00Z'),
    content: {
      version: 2,
      role: over.role ?? 'Engineer',
      company: over.company ?? 'Acme',
      research: {
        company: 'Acme',
        role: 'Engineer',
        status: 'ok',
        whatTheyDo: [
          { text: 'Acme builds anvils for cartoon coyotes.', sourceIndex: 0 },
        ],
        recentInfo: [
          { text: 'Acme raised a round to expand anvil production.', sourceIndex: 1 },
        ],
        roleFocus: [
          { text: 'Acme builds anvils for cartoon coyotes.', sourceIndex: 0 },
        ],
        sources: [SOURCE_ONE, SOURCE_TWO],
        queries: ['Acme company', 'Acme engineer role'],
        notes: ['Research completed with 2 sources.'],
        ...over.research,
      },
      questions: {
        company: 'Acme',
        role: 'Engineer',
        questions: [
          {
            category: 'behavioral',
            text: 'Tell me about a time you shipped something hard.',
            grounding: [{ kind: 'resume', excerpt: 'Built things at Acme' }],
          },
          {
            category: 'technical',
            text: 'How would you test an anvil pipeline?',
            grounding: [
              {
                kind: 'research',
                excerpt: 'Acme builds anvils for cartoon coyotes.',
                sourceIndex: 0,
                url: SOURCE_ONE.url,
              },
            ],
          },
          {
            category: 'company_fit',
            text: 'Why do you want to work at Acme?',
            grounding: [],
          },
        ],
        notes: ['Questions generated from resume and research.'],
        ...over.questions,
      },
      talkingPoints: {
        sets: [
          {
            questionIndex: 0,
            category: 'behavioral',
            format: 'star',
            points: [
              {
                label: 'situation',
                text: 'Set the scene.',
                grounding: [{ kind: 'resume', excerpt: 'Built things at Acme' }],
              },
              { label: 'task', text: 'Name your job.', grounding: [] },
              { label: 'action', text: 'Describe what you did.', grounding: [] },
              { label: 'result', text: 'Give the outcome.', grounding: [] },
            ],
          },
          {
            questionIndex: 1,
            category: 'technical',
            format: 'bullets',
            points: [
              {
                label: null,
                text: 'Talk about test coverage.',
                grounding: [
                  {
                    kind: 'research',
                    excerpt: 'Acme builds anvils for cartoon coyotes.',
                    sourceIndex: 0,
                    url: SOURCE_ONE.url,
                  },
                ],
              },
            ],
          },
        ],
        notes: ['Talking points quoted the resume where possible.'],
        ...over.talkingPoints,
      },
    },
  } as PrepDocRow;
}

function renderV2(over: V2Over = {}): string {
  return renderToStaticMarkup(<PrepDocView doc={makeV2Doc(over)} />);
}

/** A no_info research result: no sources, notes carry the whole explanation. */
function makeNoInfoDoc(notes: string[] = ['No reliable public information found for Acme.']) {
  return makeV2Doc({
    research: {
      status: 'no_info',
      reason: 'no_results',
      whatTheyDo: [],
      recentInfo: [],
      roleFocus: [],
      sources: [],
      queries: ['Acme company'],
      notes,
    },
    talkingPoints: { sets: [], notes: [] },
  });
}

// ---------------------------------------------------------------------------
// v1 — legacy rendering must keep working
// ---------------------------------------------------------------------------

describe('PrepDocView (v1 legacy)', () => {
  it('renders heading, date, questions and talking points', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeDoc()} />);
    expect(html).toContain('Interview prep: Engineer at Acme');
    expect(html).toContain('2026-03-04');
    expect(html).toContain('<ol>');
    expect(html).toContain('<li>Why Acme?</li>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>Shipped X</li>');
    expect(html).toContain('Acme makes anvils');
    expect(html).toContain('Anyone with the link');
  });

  it('escapes HTML in content', () => {
    const html = renderToStaticMarkup(
      <PrepDocView
        doc={makeDoc({ role: '<script>alert(1)</script>', questions: ['<img src=x>'] })}
      />,
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x&gt;');
  });

  it('tolerates missing companyResearch', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeDoc({ companyResearch: undefined })} />,
    );
    expect(html).toContain('No company research available.');
  });

  it('renders the created date as a machine-readable time element', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeDoc()} />);
    expect(html).toContain('<time dateTime="2026-03-04">');
  });
});

// ---------------------------------------------------------------------------
// v2 — header
// ---------------------------------------------------------------------------

describe('PrepDocView (v2) header', () => {
  it('renders the heading, created date, unlisted notice and resume note', () => {
    const html = renderV2();
    expect(html).toContain('Interview prep: Engineer at Acme');
    expect(html).toContain('<time dateTime="2026-03-04">');
    expect(html).toContain('This link is unlisted. Anyone with the link can view this document.');
    expect(html).toContain('quotes lines from your resume');
  });
});

// ---------------------------------------------------------------------------
// v2 — research
// ---------------------------------------------------------------------------

describe('PrepDocView (v2) company research', () => {
  it('renders the three research subsections with facts and citations', () => {
    const html = renderV2();
    expect(html).toContain('What they do');
    expect(html).toContain('Recent news');
    expect(html).toContain('Role focus');
    expect(html).toContain('Acme builds anvils for cartoon coyotes.');
    expect(html).toContain('Acme raised a round to expand anvil production.');
  });

  it('cites a fact with a link to its source', () => {
    const html = renderV2();
    expect(html).toContain('href="#source-1"');
    expect(html).toContain('href="#source-2"');
  });

  it('omits an empty subsection rather than rendering an empty heading', () => {
    const html = renderV2({
      research: { recentInfo: [] },
    });
    expect(html).toContain('What they do');
    expect(html).not.toContain('Recent news');
  });

  it('renders no_info research notes verbatim and invents no replacement facts', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeNoInfoDoc(['No reliable public information found for Acme.'])} />,
    );
    expect(html).toContain('No reliable public information found for Acme.');
    // The notes are the content: no subsection headings, no substitute prose.
    expect(html).not.toContain('What they do');
    expect(html).not.toContain('Recent news');
    expect(html).not.toContain('Role focus');
  });

  it('renders ambiguous research notes verbatim', () => {
    const html = renderToStaticMarkup(
      <PrepDocView
        doc={makeV2Doc({
          research: {
            status: 'ambiguous',
            whatTheyDo: [],
            recentInfo: [],
            roleFocus: [],
            sources: [],
            notes: ['Search results point at several unrelated companies named Acme.'],
          },
        })}
      />,
    );
    expect(html).toContain('several unrelated companies named Acme');
  });
});

// ---------------------------------------------------------------------------
// v2 — questions, evidence and talking points
// ---------------------------------------------------------------------------

describe('PrepDocView (v2) likely questions', () => {
  it('groups questions under their category headings in a fixed order', () => {
    const html = renderV2();
    const behavioral = html.indexOf('Behavioral');
    const technical = html.indexOf('Technical');
    const companyFit = html.indexOf('Company fit');
    expect(behavioral).toBeGreaterThan(-1);
    expect(technical).toBeGreaterThan(behavioral);
    expect(companyFit).toBeGreaterThan(technical);
  });

  it('skips a category with no questions', () => {
    const html = renderV2({
      questions: {
        questions: [
          {
            category: 'technical',
            text: 'How would you test an anvil pipeline?',
            grounding: [],
          },
        ],
      },
      talkingPoints: { sets: [], notes: [] },
    });
    expect(html).toContain('Technical');
    expect(html).not.toContain('Behavioral');
    expect(html).not.toContain('Company fit');
  });

  it('shows the question text', () => {
    const html = renderV2();
    expect(html).toContain('Tell me about a time you shipped something hard.');
    expect(html).toContain('How would you test an anvil pipeline?');
    expect(html).toContain('Why do you want to work at Acme?');
  });

  it('shows a resume grounding excerpt labelled as coming from the resume', () => {
    const html = renderV2();
    expect(html).toContain('From your resume:');
    expect(html).toContain('Built things at Acme');
  });

  it('shows a research grounding excerpt with a citation link', () => {
    const html = renderV2();
    expect(html).toContain('Acme builds anvils for cartoon coyotes.');
    expect(html).toContain('href="#source-1"');
  });

  it('renders STAR labels capitalized for a star talking-point set', () => {
    const html = renderV2();
    expect(html).toContain('Situation:');
    expect(html).toContain('Task:');
    expect(html).toContain('Action:');
    expect(html).toContain('Result:');
  });

  it('renders a bullets set as a plain list with no STAR labels', () => {
    const html = renderV2({
      questions: {
        questions: [
          {
            category: 'technical',
            text: 'How would you test an anvil pipeline?',
            grounding: [],
          },
        ],
      },
      // Index 0 is the only question now, so the bullets set has to sit there.
      talkingPoints: {
        sets: [
          {
            questionIndex: 0,
            category: 'technical',
            format: 'bullets',
            points: [{ label: null, text: 'Talk about test coverage.', grounding: [] }],
          },
        ],
        notes: [],
      },
    });
    expect(html).toContain('Talk about test coverage.');
    expect(html).not.toContain('Situation:');
    expect(html).not.toContain('Task:');
    expect(html).not.toContain('Action:');
    expect(html).not.toContain('Result:');
  });

  it('renders a question with no talking-point set without crashing or inventing points', () => {
    const html = renderV2({ talkingPoints: { sets: [], notes: [] } });
    expect(html).toContain('Tell me about a time you shipped something hard.');
    expect(html).toContain('How would you test an anvil pipeline?');
    expect(html).not.toContain('Set the scene.');
    expect(html).not.toContain('Talk about test coverage.');
  });

  it('ignores a talking-point set whose questionIndex matches no question', () => {
    const html = renderV2({
      talkingPoints: {
        sets: [
          {
            questionIndex: 99,
            category: 'behavioral',
            format: 'star',
            points: [{ label: 'situation', text: 'Orphaned point.', grounding: [] }],
          },
        ],
        notes: [],
      },
    });
    expect(html).not.toContain('Orphaned point.');
  });

  it('renders generation notes from both questions and talking points verbatim', () => {
    const html = renderV2();
    expect(html).toContain('Generation notes');
    expect(html).toContain('Questions generated from resume and research.');
    expect(html).toContain('Talking points quoted the resume where possible.');
  });

  it('omits the generation notes block when both note lists are empty', () => {
    const html = renderV2({
      questions: { notes: [] },
      talkingPoints: { sets: [], notes: [] },
    });
    expect(html).not.toContain('Generation notes');
  });
});

// ---------------------------------------------------------------------------
// v2 — sources
// ---------------------------------------------------------------------------

describe('PrepDocView (v2) sources', () => {
  it('renders an ordered list with an anchor id per source', () => {
    const html = renderV2();
    expect(html).toContain('<ol');
    expect(html).toContain('id="source-1"');
    expect(html).toContain('id="source-2"');
  });

  it('links a source title to its URL', () => {
    const html = renderV2();
    expect(html).toContain('href="https://example.com/acme"');
    expect(html).toContain('Acme company page');
  });

  it('shows the hostname and the published date when there is one', () => {
    const html = renderV2();
    expect(html).toContain('example.com');
    expect(html).toContain('2026-01-02');
  });

  it('renders a very long URL without letting it break the layout', () => {
    const longUrl =
      'https://news.example.com/2026/01/02/a-very-long-article-slug-that-keeps-going-and-going-and-going';
    const html = renderV2({
      research: {
        sources: [
          { title: 'Long', url: longUrl, snippet: 'x', publishedDate: '2026-01-02' },
        ],
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
      },
    });
    expect(html).toContain(`href="${longUrl}"`);
    expect(html).toContain('news.example.com');
  });

  it('opens source links in a new tab without leaking the referrer', () => {
    const html = renderV2();
    expect(html).toContain('target="_blank"');
    expect(html).toContain('rel="noopener noreferrer"');
  });

  it('never emits a javascript: href', () => {
    const html = renderV2({
      research: {
        sources: [
          {
            title: 'Definitely fine',
            url: 'javascript:alert(1)',
            snippet: 'x',
            publishedDate: null,
          },
        ],
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
      },
    });
    expect(html).not.toContain('href="javascript');
    expect(html).not.toContain('javascript:alert(1)"');
    // The raw URL still shows as inert text so a reader can see what was stored.
    expect(html).toContain('javascript:alert(1)');
  });

  it('renders a source with an unparseable URL as text rather than a link', () => {
    const html = renderV2({
      research: {
        sources: [
          { title: 'Broken', url: 'not a url', snippet: 'x', publishedDate: null },
        ],
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
      },
    });
    expect(html).not.toContain('href="not a url"');
    expect(html).toContain('Broken');
  });

  it('shows the no-sources message and points at the research notes', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeNoInfoDoc()} />);
    expect(html).toContain(
      'No sources: the research step found no verifiable public information.',
    );
    expect(html).toContain('research notes above');
  });

  it('always renders the Sources section even when there are no sources', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeNoInfoDoc()} />);
    expect(html).toContain('Sources');
  });

  it('always renders the Sources section when research is ok but sources are empty', () => {
    const html = renderV2({
      research: {
        status: 'ok',
        sources: [],
        whatTheyDo: [],
        recentInfo: [],
        roleFocus: [],
      },
    });
    expect(html).toContain('Sources');
    expect(html).toContain('No sources:');
  });
});

// ---------------------------------------------------------------------------
// v2 — the "View as Markdown" link
// ---------------------------------------------------------------------------

describe('PrepDocView markdown link', () => {
  const MARKDOWN_HREF = '/doc/2f1c9b7e-0d3a-4a6f-9c2e-5b8d1f4a7c30/markdown';

  it('renders the link with the given href when the prop is supplied (v2)', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeV2Doc()} markdownHref={MARKDOWN_HREF} />,
    );
    expect(html).toContain('View as Markdown');
    expect(html).toContain(`href="${MARKDOWN_HREF}"`);
  });

  it('renders the link in the v1 legacy rendering too', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeDoc()} markdownHref={MARKDOWN_HREF} />,
    );
    expect(html).toContain('View as Markdown');
    expect(html).toContain(`href="${MARKDOWN_HREF}"`);
  });

  it('renders nothing at all when the prop is absent (v2)', () => {
    const html = renderV2();
    expect(html).not.toContain('View as Markdown');
    expect(html).not.toContain('/markdown');
  });

  it('renders nothing at all when the prop is absent (v1)', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeDoc()} />);
    expect(html).not.toContain('View as Markdown');
    expect(html).not.toContain('/markdown');
  });

  it('emits an anchor, not a button or a client-side link', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeV2Doc()} markdownHref={MARKDOWN_HREF} />,
    );
    expect(html).toMatch(/<a[^>]*href="\/doc\/[^"]+\/markdown"[^>]*>View as Markdown<\/a>/);
  });

  it('escapes an href that tries to break out of the attribute', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeV2Doc()} markdownHref={'/doc/x"><script>alert(1)</script>'} />,
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});

// ---------------------------------------------------------------------------
// v2 — escaping
// ---------------------------------------------------------------------------

describe('PrepDocView (v2) escaping', () => {
  it('escapes HTML in the role and company', () => {
    const html = renderV2({ role: '<script>alert(1)</script>', company: '<b>Acme</b>' });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>Acme</b>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;b&gt;Acme&lt;/b&gt;');
  });

  it('escapes HTML in question text', () => {
    const html = renderV2({
      questions: {
        questions: [
          { category: 'behavioral', text: '<img src=x onerror=alert(1)>', grounding: [] },
        ],
      },
      talkingPoints: { sets: [], notes: [] },
    });
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes HTML in quoted excerpts and notes', () => {
    const html = renderV2({
      research: {
        notes: ['<script>alert("notes")</script>'],
        whatTheyDo: [{ text: '<script>alert("fact")</script>', sourceIndex: 0 }],
      },
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(&quot;notes&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;script&gt;alert(&quot;fact&quot;)&lt;/script&gt;');
  });

  it('escapes HTML in a source title', () => {
    const html = renderV2({
      research: {
        sources: [
          {
            title: '<script>alert(1)</script>',
            url: 'https://example.com/acme',
            snippet: 'x',
            publishedDate: null,
          },
        ],
      },
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('never uses dangerouslySetInnerHTML', () => {
    const html = renderV2();
    expect(html).not.toContain('dangerouslySetInnerHTML');
  });
});
