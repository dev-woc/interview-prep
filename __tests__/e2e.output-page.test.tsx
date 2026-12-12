/**
 * WAY-124 — end-to-end integration test for the output page.
 *
 * This is the one test that drives the *whole* flow the way a request does:
 *
 *   resume + role + company  ->  `generatePrepDoc` (the real server action)
 *                            ->  the real pipeline (research -> questions ->
 *                                talking points)
 *                            ->  a store
 *                            ->  `Page` at `/doc/<token>` (the real route)
 *                            ->  HTML
 *
 * Everything outside the app's own code is faked, so the test is hermetic: it needs
 * no network and no database.
 *
 *   - `@/lib/db` is mocked, so `getPool()` returns an in-memory fake `Pool` that
 *     understands exactly the two statements `lib/prep-docs.ts` issues. Nothing
 *     constructs a real `pg.Pool`, so no connection string is ever read.
 *   - `@/lib/research/search-provider`'s `getSearchProvider` is mocked, so the
 *     research step searches a fixed set of synthetic hits instead of the network.
 *   - `next/navigation` is mocked: `redirect` throws `NEXT_REDIRECT:<url>` (as the
 *     real one does, which is why the action calls it outside its try/catch) and
 *     `notFound` throws.
 *
 * The fixtures are obviously synthetic: `example.com` URLs, an `example.invalid`
 * contact address, a fictional company. Nothing here is a real prep doc.
 *
 * Assertions are on *contained content*, never on the exact full HTML of the page.
 * The one exception is the "View as Markdown" link: this test asserts only that
 * the page renders it with the right `href`, because that is the whole of this
 * page's contract with the markdown export. The `/doc/<token>/markdown` route
 * itself is owned by another change and is deliberately NOT exercised here — no
 * request is made to it, so this test stays hermetic and does not pin its
 * response shape, status code or content type.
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

  /**
   * The in-memory stand-in for `Pool.query`.
   *
   * It handles exactly the two statements `lib/prep-docs.ts` runs, and throws on
   * anything else so an unexpected query is a loud failure rather than a silent
   * empty result that would make an assertion pass for the wrong reason.
   */
  const query = vi.fn(async (sql: string, params: unknown[]) => {
    if (/insert\s+into\s+prep_docs/i.test(sql)) {
      const token = params[0] as string;
      // The action stores `JSON.stringify(content)`, so what comes back out is
      // parsed exactly as `pg` would hand a `jsonb` column back: an object.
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
      const token = params[0] as string;
      const row = rows.get(token);
      return { rows: row ? [row] : [] };
    }
    throw new Error(`unexpected SQL in the fake pool: ${sql}`);
  });

  return {
    rows,
    query,
    pool: { query },
    // `redirect` throws, exactly as the real one does. That is load-bearing: it is
    // why `generatePrepDoc` calls it outside its try/catch.
    redirect: vi.fn((url: string) => {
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
  return {
    ...actual,
    // The action resolves this at request time; the test decides what it returns.
    getSearchProvider: fakes.getSearchProvider,
  };
});

import { generatePrepDoc } from '@/app/actions';
import Page, { generateMetadata } from '@/app/doc/[token]/page';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const COMPANY = 'Northwind Trading Company';
const ROLE = 'Logistics Analyst';

/**
 * The resume's contact block. It sits on unbulleted lines, so the pipeline has
 * nothing to quote from it — and must not put it in the document anyway.
 */
const CONTACT_NAME = 'Alex Sample';
const CONTACT_LINE = 'alex.sample@example.invalid';

const RESUME = [
  CONTACT_NAME,
  CONTACT_LINE,
  '',
  'EXPERIENCE',
  `${COMPANY} - ${ROLE}`,
  '- Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model in Python.',
  '- Migrated 14 legacy spreadsheets into a Postgres warehouse used by the whole team.',
].join('\n');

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
];

/**
 * Phrases that exist ONLY in the synthetic search hits above. If one of these turns
 * up in a run where the provider returned nothing, a company fact was invented.
 */
const RESEARCH_ONLY_PHRASES = [
  'freight forwarding',
  'eastern seaboard',
  'carrier reporting',
  'new hub',
];

const UUID_V4_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const VALID_INPUT = { resume: RESUME, role: ROLE, company: COMPANY };

/**
 * Submit the form the way the browser does, and return the URL the action
 * redirected to. `redirect` throwing is the success path, not a failure.
 */
async function submitAndCaptureRedirect(fields = VALID_INPUT): Promise<string> {
  try {
    await generatePrepDoc({ error: null }, form(fields));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith('NEXT_REDIRECT:')) throw error;
    return message.slice('NEXT_REDIRECT:'.length);
  }
  throw new Error('generatePrepDoc returned without redirecting');
}

/** Generate a doc through the real action, then render the real `/doc/<token>` route. */
async function generateAndRender(fields = VALID_INPUT): Promise<{ html: string; token: string }> {
  const url = await submitAndCaptureRedirect(fields);
  expect(url).toMatch(/^\/doc\/[0-9a-f-]+$/i);
  const token = url.slice('/doc/'.length);
  const element = await Page({ params: Promise.resolve({ token }) });
  return { html: renderToStaticMarkup(element), token };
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
// The full flow
// ---------------------------------------------------------------------------

describe('end to end: resume + role + company in, rendered page out', () => {
  it('redirects to a /doc/<uuid v4> share URL', async () => {
    const url = await submitAndCaptureRedirect();
    const token = url.slice('/doc/'.length);
    expect(url).toBe(`/doc/${token}`);
    expect(token).toMatch(UUID_V4_RE);
    expect(fakes.redirect).toHaveBeenCalledWith(url);
  });

  it('stores a v2 document under the token it redirected to', async () => {
    const url = await submitAndCaptureRedirect();
    const token = url.slice('/doc/'.length);
    const stored = fakes.rows.get(token);
    expect(stored).toBeDefined();
    expect((stored!.content as { version: number }).version).toBe(2);
    expect((stored!.content as { role: string }).role).toBe(ROLE);
    expect((stored!.content as { company: string }).company).toBe(COMPANY);
  });

  it('renders the heading, questions, talking points and sources', async () => {
    const { html } = await generateAndRender();

    // (a) The page names the role and company that were submitted.
    expect(html).toContain(`Interview prep: ${ROLE} at ${COMPANY}`);

    // Questions: the section, its category subsections, and a resume-grounded quote.
    expect(html).toContain('Likely questions');
    expect(html).toContain('Behavioral');
    expect(html).toContain('Technical');
    expect(html).toContain('Company fit');
    expect(html).toContain('From your resume:');

    // Talking points: a real STAR arc, built from the resume's own bullets.
    expect(html).toContain('Situation:');
    expect(html).toContain('Task:');
    expect(html).toContain('Action:');
    expect(html).toContain('Result:');
    expect(html).toContain('Cut warehouse dwell time by 32%');
  });

  it('renders the sources list with a title, href and anchor id for every source', async () => {
    const { html } = await generateAndRender();

    expect(html).toContain('Sources');

    // The Sources section is the last section on the page, so everything from its
    // heading onward is the source list and nothing else.
    const sourcesHtml = html.slice(html.lastIndexOf('>Sources<'));
    expect(sourcesHtml).toContain('<ol');

    HITS.forEach((hit, index) => {
      expect(sourcesHtml, `source ${index + 1} title`).toContain(hit.title);
      expect(sourcesHtml, `source ${index + 1} href`).toContain(`href="${hit.url}"`);
      expect(sourcesHtml, `source ${index + 1} anchor`).toContain(`id="source-${index + 1}"`);
    });

    // The sources list is only as long as the hits that survived the relevance gate.
    expect(sourcesHtml).not.toContain('id="source-4"');
  });

  it('renders a "View as Markdown" link pointing at the token’s markdown URL', async () => {
    const { html, token } = await generateAndRender();

    // The href is built from the token that was actually redirected to, so the
    // link cannot drift from the doc it is on.
    expect(html).toContain(`href="/doc/${token}/markdown"`);
    expect(html).toContain('View as Markdown');

    // It is a plain anchor to a server-rendered document, not a client route.
    expect(html).toContain('<a');
    expect(html).not.toContain('<script>');
  });

  it('never puts the raw, unquoted resume contact block in the page', async () => {
    const { html } = await generateAndRender();

    // The pipeline quotes bullets and the employer heading; it must never reproduce
    // the name/contact lines it had no reason to quote.
    expect(html).not.toContain(CONTACT_LINE);
    expect(html).not.toContain(CONTACT_NAME);
  });

  it('keeps the document out of search indexes', async () => {
    const url = await submitAndCaptureRedirect();
    const token = url.slice('/doc/'.length);

    const metadata = await generateMetadata({ params: Promise.resolve({ token }) });
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(metadata.title).toContain(ROLE);
    expect(metadata.title).toContain(COMPANY);
  });
});

// ---------------------------------------------------------------------------
// Unknown token
// ---------------------------------------------------------------------------

describe('end to end: an unknown token', () => {
  it('calls notFound instead of rendering a page', async () => {
    const unknown = '3b241101-e2bb-4255-8caf-4136c566a962';
    expect(fakes.rows.has(unknown)).toBe(false);

    await expect(Page({ params: Promise.resolve({ token: unknown }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    expect(fakes.notFound).toHaveBeenCalled();
  });

  it('still reports noindex for a token that does not exist', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ token: '3b241101-e2bb-4255-8caf-4136c566a962' }),
    });
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it('rejects a token that is not a UUID v4 without querying', async () => {
    const { html } = await generateAndRender();
    expect(html).toContain('Sources');

    fakes.query.mockClear();
    await expect(Page({ params: Promise.resolve({ token: 'not-a-uuid' }) })).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    // A malformed token is rejected before the database is consulted at all, so the
    // route cannot be used to probe which tokens exist.
    expect(fakes.query).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// No search provider
// ---------------------------------------------------------------------------

describe('end to end: no search provider available', () => {
  it('still yields a page, says there are no sources, and invents no facts', async () => {
    fakes.getSearchProvider.mockReturnValue(null);

    const { html } = await generateAndRender();

    // The document is still produced and still names the role and company.
    expect(html).toContain(`Interview prep: ${ROLE} at ${COMPANY}`);

    // The Sources section is present and honest about there being nothing.
    expect(html).toContain('Sources');
    expect(html).toContain('No sources');

    // Nothing from the (unused) search hits leaked in, and no source was invented.
    for (const phrase of RESEARCH_ONLY_PHRASES) {
      expect(html, `invented fact: "${phrase}"`).not.toContain(phrase);
    }
    expect(html).not.toContain('href="https://example.com/');

    // Questions and talking points still exist — they are grounded in the resume,
    // which was supplied, rather than in research, which was not.
    expect(html).toContain('Likely questions');
    expect(html).toContain('Cut warehouse dwell time by 32%');
  });

  it('stores the run as no_info rather than as a successful research result', async () => {
    fakes.getSearchProvider.mockReturnValue(null);

    const url = await submitAndCaptureRedirect();
    const stored = fakes.rows.get(url.slice('/doc/'.length));
    const research = (stored!.content as { research: { status: string; sources: unknown[] } })
      .research;
    expect(research.status).toBe('no_info');
    expect(research.sources).toEqual([]);
  });
});
