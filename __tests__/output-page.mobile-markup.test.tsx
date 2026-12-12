/**
 * WAY-124 — markup-level guarantees that keep `/doc/<token>` usable on a
 * mobile-width viewport.
 *
 * The page has to be readable at a narrow viewport (acceptance criterion (b)),
 * and a prep doc is exactly the kind of link that gets opened on a phone: it is
 * shared by link, it is long, and most of its bulk is the source list. Two things
 * make or break that, and both are properties of the *markup*, not of a
 * screenshot:
 *
 *   1. The viewport meta, so the browser lays the page out at device width rather
 *      than at a desktop width and zooming out (`app/layout.tsx`'s `viewport`).
 *   2. Nothing in the rendered tree that pins the layout wider than the viewport —
 *      no fixed pixel width, no unescaped markup, and source links that are real,
 *      safe links rather than raw URLs spilling out of their box.
 *
 * The source list is also the one place user-influenced data can become an active
 * link: its URLs come off a web search. So the same test pins the link contract
 * (`http(s)`, `target="_blank"`, `rel="noopener noreferrer"`, and *no* href at all
 * for anything else) that keeps a shared doc from being a stored-XSS vector.
 *
 * Harness: the same hermetic one as `__tests__/e2e.output-page.test.tsx` and
 * `__tests__/e2e.markdown-export.test.ts` — a fake in-memory `Pool`, a fake search
 * provider, and a fake `next/navigation`. No network, no database, no keys.
 *
 * Where a case cannot be reached through the pipeline (a snippet's HTML tags are
 * stripped by the research step's `cleanText` before it is ever stored), the
 * component is rendered directly with a hand-built v2 row, which is the same thing
 * the page does with a row that came out of the database.
 *
 * Fixtures are obviously synthetic: `example.com` URLs, a fictional company, an
 * `example.invalid` contact.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

/**
 * `vi.hoisted` so the fakes exist before the `vi.mock` factories below run — the
 * factories are hoisted above the imports, so they cannot close over ordinary
 * module-scope bindings.
 */
const fakes = vi.hoisted(() => {
  type StoredRow = {
    id: string;
    share_token: string;
    content: unknown;
    created_at: Date;
  };

  /** token -> row. The whole "database" for this test. */
  const rows = new Map<string, StoredRow>();

  const query = vi.fn(async (sql: string, params: unknown[]) => {
    if (/insert\s+into\s+prep_docs/i.test(sql)) {
      const token = params[0] as string;
      const content: unknown = JSON.parse(params[1] as string);
      const row: StoredRow = {
        id: `row-${rows.size + 1}`,
        share_token: token,
        content,
        created_at: new Date('2026-12-12T00:00:00.000Z'),
      };
      rows.set(token, row);
      return { rows: [{ id: row.id, share_token: token }] };
    }
    if (/select/i.test(sql)) {
      const row = rows.get(params[0] as string);
      return { rows: row ? [row] : [] };
    }
    throw new Error(`unexpected SQL in the fake pool: ${sql}`);
  });

  return {
    rows,
    query,
    pool: { query },    redirect: vi.fn((url: string) => {
      throw new Error(`NEXT_REDIRECT:${url}`);
    }),
    notFound: vi.fn(() => {
      throw new Error('NEXT_NOT_FOUND');
    }),
    search: vi.fn(),
    getSearchProvider: vi.fn(),
  };
});

vi.mock('@/lib/db', () => ({ getPool: () => fakes.pool }));
vi.mock('next/navigation', () => ({
  redirect: fakes.redirect,
  notFound: fakes.notFound,
}));
vi.mock('@/lib/research/search-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/research/search-provider')>();
  return { ...actual, getSearchProvider: fakes.getSearchProvider };
});

import { generatePrepDoc } from '@/app/actions';
import Page from '@/app/doc/[token]/page';
import { PrepDocView } from '@/components/PrepDocView';
import { viewport } from '@/app/layout';
import type { PrepDocRow } from '@/lib/prep-docs';
import type { PrepDocContentV2 } from '@/lib/prep-doc-content';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const COMPANY = 'Northwind Trading Company';
const ROLE = 'Logistics Analyst';

const RESUME = [
  'Alex Sample',
  'alex.sample@example.invalid',
  '',
  'EXPERIENCE',
  `${COMPANY} - ${ROLE}`,
  '- Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model in Python.',
  '- Migrated 14 legacy spreadsheets into a Postgres warehouse used by the whole team.',
].join('\n');

/**
 * A URL that is NOT http(s). `safeHttpUrl` in `PrepDocView` must refuse to make it
 * a link — in a document that is deliberately shared by link, `javascript:` would
 * otherwise be a stored-XSS vector.
 */
const JS_URL = 'javascript:alert(1)';

/** A URL that is http(s) but tries to break out of the href attribute. */
const ATTRIBUTE_BREAKOUT_URL = 'https://example.com/a"><script>alert(1)</script>';

/** Synthetic search hits. Real-looking URLs, obviously fictional content. */
const HITS = [
  {
    title: COMPANY,
    url: 'https://example.com/northwind',
    snippet: `${COMPANY} is a freight forwarding business that operates warehouses along the eastern seaboard.`,
    publishedDate: null,
  },
  {
    title: `${COMPANY} opens a new hub`,
    url: 'https://example.com/northwind-hub',
    snippet: `${COMPANY} said the new hub will handle freight moving through the port.`,
    publishedDate: '2026-09-01',
  },
  {
    title: `${COMPANY} ${ROLE} role`,
    url: 'https://example.com/northwind-role',
    snippet: `The ${COMPANY} ${ROLE} will own inbound scheduling and carrier reporting.`,
    publishedDate: null,
  },
  {
    // The unsafe-protocol hit. Its snippet carries the company name so it passes
    // the relevance gate and actually reaches the renderer.
    title: `${COMPANY} unsafe link`,
    url: JS_URL,
    snippet: `${COMPANY} published a page that a search provider returned with a non-http URL.`,
    publishedDate: null,
  },
  {
    // The attribute-breakout hit, for the escaping assertions.
    title: `${COMPANY} breakout link`,
    url: ATTRIBUTE_BREAKOUT_URL,
    snippet: `${COMPANY} published a page whose URL contains characters that must be escaped.`,
    publishedDate: null,
  },
];

/** The hits whose URLs are plain http(s) and must come out as ordinary links. */
const SAFE_HITS = HITS.filter(
  (hit) => hit.url.startsWith('http') && hit.url !== ATTRIBUTE_BREAKOUT_URL,
);

/**
 * The breakout URL as React actually writes it into the attribute: `<`, `>`, `"`
 * and `&` escaped, so the value cannot terminate the attribute early.
 */
const ESCAPED_ATTRIBUTE_BREAKOUT_URL =
  'https://example.com/a&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

/** Submit the form the way the browser does, and return the token it redirected to. */
async function submitAndCaptureToken(): Promise<string> {
  try {
    await generatePrepDoc({ error: null }, form({ resume: RESUME, role: ROLE, company: COMPANY }));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith('NEXT_REDIRECT:')) throw error;
    return message.slice('NEXT_REDIRECT:'.length).slice('/doc/'.length);
  }
  throw new Error('generatePrepDoc returned without redirecting');
}

/** Generate a doc through the real action, then render the real `/doc/<token>` page. */
async function generateAndRender(): Promise<{ html: string; token: string }> {
  const token = await submitAndCaptureToken();
  const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ token }) }));
  return { html, token };
}

/** Every `href` in a markup string, in document order. */
function hrefs(html: string): string[] {
  return Array.from(html.matchAll(/href="([^"]*)"/g)).map((m) => m[1]);
}

/** Every `id` in a markup string, in document order. */
function ids(html: string): string[] {
  return Array.from(html.matchAll(/id="([^"]*)"/g)).map((m) => m[1]);
}

/** The `<li>` markup of the Sources list, which is the last section on the page. */
function sourcesMarkup(html: string): string {
  const start = html.lastIndexOf('>Sources<');
  expect(start, 'the page has a Sources heading').toBeGreaterThan(-1);
  return html.slice(start);
}

// ---------------------------------------------------------------------------
// A hand-built v2 doc, for the cases the pipeline cannot produce
// ---------------------------------------------------------------------------

/**
 * A v2 row with HTML inside its snippet and its title.
 *
 * The research step's `cleanText` strips tags out of a snippet before it is ever
 * stored, so this shape cannot arrive through the pipeline — but a row is untrusted
 * JSON read back out of the database, and `PrepDocView` is the thing that has to
 * survive it. This is the same row shape the page renders, supplied directly.
 */
function docWithHtmlInContent(): PrepDocRow {
  const content: PrepDocContentV2 = {
    version: 2,
    role: ROLE,
    company: COMPANY,
    generatedAt: '2026-12-12T09:30:00.000Z',
    research: {
      company: COMPANY,
      role: ROLE,
      status: 'ok',
      whatTheyDo: [
        {
          text: `${COMPANY} builds <img src=x onerror=alert(1)> widgets.`,
          sourceIndex: 0,
        },
      ],
      recentInfo: [],
      roleFocus: [],
      sources: [
        {
          title: `${COMPANY} <script>alert(1)</script> page`,
          url: 'https://example.com/northwind',
          snippet: `${COMPANY} builds <img src=x onerror=alert(1)> widgets.`,
          publishedDate: null,
        },
      ],
      queries: [`${COMPANY} company what they do`],
      notes: ['Synthetic row for a markup-escaping check.'],
    },
    questions: {
      company: COMPANY,
      role: ROLE,
      questions: [
        {
          category: 'behavioral',
          text: `You wrote "<b>shipped it</b>" — walk me through it.`,
          grounding: [{ kind: 'resume', excerpt: '<b>shipped it</b>' }],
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
            { label: 'situation', text: 'Situation: <em>set the scene</em>.', grounding: [] },
          ],
        },
      ],
      notes: [],
    },
  };
  return {
    id: 'row-html',
    shareToken: '2f1c9b7e-0d3a-4a6f-9c2e-5b8d1f4a7c30',
    content,
    createdAt: new Date('2026-12-12T00:00:00.000Z'),
  };
}

beforeEach(() => {
  fakes.rows.clear();
  fakes.query.mockClear();
  fakes.redirect.mockClear();
  fakes.notFound.mockClear();
  fakes.search.mockReset();
  fakes.getSearchProvider.mockReset();
  fakes.search.mockResolvedValue(HITS);
  fakes.getSearchProvider.mockReturnValue({ name: 'fake', search: fakes.search });
});

// ---------------------------------------------------------------------------
// Viewport
// ---------------------------------------------------------------------------

describe('the app declares a device-width viewport', () => {
  it('exports `width: device-width` and `initialScale: 1` from the root layout', () => {
    // Without this the browser assumes a ~980px desktop layout and scales it down,
    // which is what makes a shared link unreadable on a phone before any CSS runs.
    expect(viewport.width).toBe('device-width');
    expect(viewport.initialScale).toBe(1);
  });

  it('does not lock the page against zooming', () => {
    // `userScalable: false` / `maximumScale: 1` would take away pinch-zoom, which
    // is the one fallback a reader has for a document this dense.
    expect(viewport.userScalable).not.toBe(false);
    expect(viewport.maximumScale).not.toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Source links
// ---------------------------------------------------------------------------

describe('mobile markup: source links', () => {
  it('renders every http(s) source as a link that opens in a new tab without a referrer', async () => {
    const { html } = await generateAndRender();
    const sources = sourcesMarkup(html);

    for (const hit of SAFE_HITS) {
      expect(sources, `source ${hit.url} is linked`).toContain(`href="${hit.url}"`);
    }

    // Every anchor in the source list carries both attributes: a tap on a phone
    // must not navigate the reader away from the doc, and the target must not be
    // handed a handle on this page.
    const anchors = Array.from(sources.matchAll(/<a\b[^>]*>/g)).map((m) => m[0]);
    expect(anchors.length).toBeGreaterThanOrEqual(SAFE_HITS.length);
    for (const anchor of anchors) {
      // The only in-page anchors here are the "View as Markdown" link and the
      // citation markers; the citation markers are also plain in-page links.
      if (!anchor.includes('href="http')) continue;
      expect(anchor, `source anchor opens in a new tab: ${anchor}`).toContain('target="_blank"');
      expect(anchor, `source anchor drops the referrer: ${anchor}`).toContain(
        'rel="noopener noreferrer"',
      );
    }
  });

  it('renders a javascript: URL as inert text with no href at all', async () => {
    const { html } = await generateAndRender();
    const sources = sourcesMarkup(html);

    // The hit reached the renderer (its snippet carried the company name), so this
    // is the real page refusing to make an unsafe URL active — not the research
    // step having dropped it earlier.
    expect(sources).toContain(`${COMPANY} unsafe link`);
    expect(sources).toContain(JS_URL);

    // It is text: no anchor wraps it, and no href anywhere on the page names it.
    // `hrefs` is non-empty first, so the negative below cannot pass by the page
    // simply having no links at all.
    const allHrefs = hrefs(html);
    expect(allHrefs.length).toBeGreaterThan(0);
    expect(allHrefs.some((href) => href.startsWith('javascript:'))).toBe(false);
    expect(html).not.toContain(`href="${JS_URL}"`);
    expect(html).not.toContain('href="javascript');

    // The reader can still see — and judge — what the pipeline stored.
    const inertAnchor = Array.from(sources.matchAll(/<a\b[^>]*>[^<]*<\/a>/g)).map((m) => m[0]);
    expect(inertAnchor.some((a) => a.includes(JS_URL))).toBe(false);
  });

  it('still renders a javascript: URL as inert text when the row is rendered directly', () => {
    // The same guarantee at the component boundary, independent of whether the
    // research step happens to keep such a hit.
    const row = docWithHtmlInContent();
    const content = row.content as PrepDocContentV2;
    const html = renderToStaticMarkup(
      <PrepDocView
        doc={{
          ...row,
          content: {
            ...content,
            research: {
              ...content.research,
              sources: [{ ...content.research.sources[0], url: JS_URL }],
            },
          },
        }}
      />,
    );

    expect(html).not.toContain(`href="${JS_URL}"`);
    expect(html).not.toContain('href="javascript');
    expect(html).toContain(JS_URL);
  });

  it('escapes a URL that tries to break out of the href attribute', async () => {
    const { html } = await generateAndRender();
    const sources = sourcesMarkup(html);

    // The URL survives `safeHttpUrl` (it parses, and it is https), so it *is* made
    // a link — the protection is React's attribute escaping, not the URL check.
    // What must not happen is the value terminating the attribute and letting the
    // rest become markup.
    expect(sources).toContain(ESCAPED_ATTRIBUTE_BREAKOUT_URL);
    expect(sources).not.toContain(ATTRIBUTE_BREAKOUT_URL);
    expect(sources).not.toContain('<script');
  });

  it('never emits a data: href either', async () => {
    const { html } = await generateAndRender();
    const allHrefs = hrefs(html);
    expect(allHrefs.length).toBeGreaterThan(0);
    expect(allHrefs.some((href) => href.startsWith('data:'))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Citations resolve
// ---------------------------------------------------------------------------

describe('mobile markup: citations resolve to their source', () => {
  it('gives every href="#source-N" a matching id="source-N"', async () => {
    const { html } = await generateAndRender();

    const citationTargets = hrefs(html)
      .filter((href) => href.startsWith('#source-'))
      .map((href) => href.slice(1));
    const sourceIds = ids(html).filter((id) => id.startsWith('source-'));

    // The doc cites its research, so there is something to resolve.
    expect(citationTargets.length).toBeGreaterThan(0);

    // Every in-page jump lands on a real element. A dangling anchor is a tap on a
    // phone that appears to do nothing.
    for (const target of citationTargets) {
      expect(sourceIds, `citation target #${target} resolves`).toContain(target);
    }

    // And the ids are the ones the source list actually declares.
    const sourceListIds = ids(sourcesMarkup(html)).filter((id) => id.startsWith('source-'));
    expect(new Set(sourceListIds)).toEqual(new Set(sourceIds));
  });

  it('numbers the source anchors consecutively from 1', async () => {
    const { html } = await generateAndRender();
    const sourceListIds = ids(sourcesMarkup(html)).filter((id) => id.startsWith('source-'));

    expect(sourceListIds).toEqual(
      Array.from({ length: sourceListIds.length }, (_, i) => `source-${i + 1}`),
    );
  });
});

// ---------------------------------------------------------------------------
// No unescaped markup
// ---------------------------------------------------------------------------

describe('mobile markup: nothing untrusted becomes markup', () => {
  it('emits no script tag and no inline event handler in the body', async () => {
    const { html } = await generateAndRender();

    expect(html).not.toContain('<script');
    expect(html).not.toContain('onerror=');
    expect(html).not.toContain('onclick=');
    expect(html).not.toContain('onload=');
    // Nothing untrusted becomes markup: the URL that carries a `<script>` comes out
    // escaped, so the tag never exists in the document.
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain(ATTRIBUTE_BREAKOUT_URL);
  });

  it('escapes HTML that arrives inside a stored snippet, title, question or point', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={docWithHtmlInContent()} />);

    // Nothing from the row becomes live markup, in any field.
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<em>');

    // It is all still there, as text.
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&lt;b&gt;shipped it&lt;/b&gt;');
    expect(html).toContain('&lt;em&gt;set the scene&lt;/em&gt;');
  });
});

// ---------------------------------------------------------------------------
// Nothing pins the layout wider than the viewport
// ---------------------------------------------------------------------------

describe('mobile markup: nothing pins the layout wider than a phone', () => {
  it('puts no fixed pixel dimension in the markup at all', async () => {
    const { html } = await generateAndRender();

    // A `width: 900px` / `min-width: 600px` / `font-size: 14px` (or a
    // `<table width=...>`) is what forces a phone to scroll sideways or to render
    // text too small to read. This page is a Server Component with a CSS module, so
    // it has no reason to carry a pixel value in its markup: sizing belongs in the
    // stylesheet, as `max-width` and relative units.
    expect(html.match(/\d+px/g) ?? []).toEqual([]);
    expect(html).not.toMatch(/width="\d+"/);
    // A `<table>` is the classic sideways-scroll source on a narrow viewport, and
    // an `<iframe>` cannot be sized to the viewport from inside the document.
    expect(html).not.toContain('<table');
    expect(html).not.toContain('<iframe');
  });

  it('renders a single main landmark with one h1', async () => {
    const { html } = await generateAndRender();

    // One landmark and one top-level heading is what makes a long document
    // navigable by a screen reader on a phone.
    expect(html.match(/<main\b/g)).toHaveLength(1);
    expect(html.match(/<h1\b/g)).toHaveLength(1);
    expect(html).toContain('Interview prep:');
  });

  it('keeps the source list in a list, so a long URL stays inside its item', async () => {
    const { html } = await generateAndRender();
    const sources = sourcesMarkup(html);

    // The list wrapper is what the stylesheet hangs `overflow-wrap: anywhere` off;
    // without it a long URL would overflow the viewport.
    expect(sources).toContain('<ol');
    expect(sources).toContain('<li');
  });
});
