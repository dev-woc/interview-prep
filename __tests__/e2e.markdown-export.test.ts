/**
 * WAY-124 — end-to-end test for the *markdown export* of a prep doc.
 *
 * `__tests__/e2e.output-page.test.tsx` drives the whole flow but stops at the HTML
 * page: it never issues a request to `/doc/<token>/markdown`, so nothing pinned the
 * second half of the feature — the same stored document served as `text/markdown`.
 * This test closes that gap. It drives:
 *
 *   resume + role + company  ->  `generatePrepDoc` (the real server action)
 *                            ->  the real pipeline (research -> questions ->
 *                                talking points)
 *                            ->  the fake store
 *                            ->  `GET /doc/<token>/markdown` (the real route
 *                                handler, the real serializer)
 *                            ->  a markdown body
 *
 * and, for the same token, the real `/doc/<token>` page as HTML — so the two
 * renderings of one document are checked against each other rather than each
 * against its own fixture.
 *
 * Everything outside the app's own code is faked, so the test is hermetic:
 *
 *   - `@/lib/db` is mocked, so `getPool()` returns an in-memory fake `Pool` that
 *     understands exactly the two statements `lib/prep-docs.ts` issues. Nothing
 *     constructs a real `pg.Pool`, so no connection string is ever read and no
 *     network connection is ever attempted.
 *   - `@/lib/research/search-provider`'s `getSearchProvider` is mocked, so the
 *     research step searches a fixed set of synthetic hits instead of the network.
 *   - `next/navigation` is mocked: `redirect` throws `NEXT_REDIRECT:<url>` (as the
 *     real one does, which is why the action calls it outside its try/catch) and
 *     `notFound` throws.
 *
 * The serializer (`lib/prep-doc-markdown.ts`) and the route are NOT mocked. The
 * body assertions run against real markdown, so this test would catch the route
 * wiring the wrong content in, or the serializer drifting from the page.
 *
 * The fixtures are obviously synthetic: `example.com` URLs, an `example.invalid`
 * contact address, a fictional company. Nothing here is a real prep doc.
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
   *
   * Kept as a named function so `beforeEach` can restore it after a test replaced
   * it with a rejecting one.
   */
  const queryImpl = async (sql: string, params: unknown[]) => {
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
  };

  const query = vi.fn(queryImpl);

  return {
    rows,
    query,
    queryImpl,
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
import Page from '@/app/doc/[token]/page';
import { GET as getMarkdown } from '@/app/doc/[token]/markdown/route';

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

/**
 * The sentence `lib/prep-doc-markdown.ts` emits (as `NO_SOURCES_MESSAGE`) when the
 * document has no sources. Copied from that file rather than paraphrased, because
 * the point of the assertion is that the two representations agree word for word.
 */
const NO_SOURCES_MESSAGE =
  'No sources: the research step found no verifiable public information. See the research notes above for what was searched and what came back.';

/** Content that must appear in *both* the markdown body and the HTML page. */
const SHARED_STRINGS = [
  `Interview prep: ${ROLE} at ${COMPANY}`,
  'Cut warehouse dwell time by 32%',
  'From your resume:',
  'Behavioral',
  'Technical',
  'Company fit',
  'Situation:',
  'Action:',
];

const UNKNOWN_TOKEN = '3b241101-e2bb-4255-8caf-4136c566a962';

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

const VALID_INPUT = { resume: RESUME, role: ROLE, company: COMPANY };

/**
 * Submit the form the way the browser does, and return the token the action
 * redirected to. `redirect` throwing is the success path, not a failure.
 */
async function submitAndCaptureToken(fields = VALID_INPUT): Promise<string> {
  try {
    await generatePrepDoc({ error: null }, form(fields));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (!message.startsWith('NEXT_REDIRECT:')) throw error;
    const url = message.slice('NEXT_REDIRECT:'.length);
    expect(url).toMatch(/^\/doc\/[0-9a-f-]+$/i);
    return url.slice('/doc/'.length);
  }
  throw new Error('generatePrepDoc returned without redirecting');
}

/** Issue the real markdown request for a token. */
function fetchMarkdown(token: string): Promise<Response> {
  return getMarkdown(new Request(`http://localhost/doc/${token}/markdown`), {
    params: Promise.resolve({ token }),
  });
}

/** Generate a doc through the real action, then request its markdown export. */
async function generateAndFetchMarkdown(
  fields = VALID_INPUT,
): Promise<{ response: Response; body: string; token: string }> {
  const token = await submitAndCaptureToken(fields);
  const response = await fetchMarkdown(token);
  return { response, body: await response.text(), token };
}

/** The numbered source lines at the end of a markdown body. */
function sourceLines(markdown: string): string[] {
  const start = markdown.indexOf('## Sources');
  expect(start, 'the markdown body has a "## Sources" section').toBeGreaterThan(-1);
  return markdown
    .slice(start)
    .split('\n')
    .filter((line) => /^\d+\. /.test(line));
}

/** Every `[n]` citation marker in a markdown body, as numbers. */
function citationNumbers(markdown: string): number[] {
  return Array.from(markdown.matchAll(/\[(\d+)\]/g)).map((m) => Number(m[1]));
}

beforeEach(() => {
  fakes.rows.clear();
  // `mockReset` then re-install the real implementation: one test below swaps in a
  // rejecting query, and this keeps that from leaking into the next one.
  fakes.query.mockReset();
  fakes.query.mockImplementation(fakes.queryImpl);
  fakes.redirect.mockClear();
  fakes.notFound.mockClear();
  fakes.search.mockReset();
  fakes.getSearchProvider.mockReset();
  fakes.search.mockResolvedValue(HITS);
  fakes.getSearchProvider.mockReturnValue({ name: 'fake', search: fakes.search });
});

// ---------------------------------------------------------------------------
// The full flow, out the markdown door
// ---------------------------------------------------------------------------

describe('end to end: the generated doc served as markdown', () => {
  it('serves 200 with the markdown content type and the no-index / no-store headers', async () => {
    const { response } = await generateAndFetchMarkdown();

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    // The HTML page sets `robots: { index: false }`; a route handler emits no
    // metadata, so the same rule has to be stated here or the markdown would be
    // indexable independently of the page.
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    // A capability URL must not sit in a shared cache, and the doc is revocable.
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('names the role and company, and has a Sources section', async () => {
    const { body } = await generateAndFetchMarkdown();

    expect(body).toContain(`Interview prep: ${ROLE} at ${COMPANY}`);
    expect(body).toContain('## Sources');
  });

  it('lists every synthetic hit that survived the relevance gate, with its title and URL', async () => {
    const { body } = await generateAndFetchMarkdown();

    const lines = sourceLines(body);
    expect(lines).toHaveLength(HITS.length);

    HITS.forEach((hit, index) => {
      expect(lines[index], `source ${index + 1} title`).toContain(hit.title);
      expect(lines[index], `source ${index + 1} url`).toContain(hit.url);
    });
  });

  it('numbers every [n] citation so it resolves to the nth source', async () => {
    const { body } = await generateAndFetchMarkdown();

    const lines = sourceLines(body);
    const numbers = citationNumbers(body);

    // The document cites its research: a body with no citation at all would mean
    // the sources list is decoration rather than the backing for the facts above.
    expect(numbers.length).toBeGreaterThan(0);

    for (const n of numbers) {
      expect(Number.isInteger(n), `citation [${n}] is an integer`).toBe(true);
      expect(n, `citation [${n}] is within the source list`).toBeGreaterThanOrEqual(1);
      expect(n, `citation [${n}] is within the source list`).toBeLessThanOrEqual(HITS.length);
      // The nth citation points at the nth source, and at that source's own URL.
      expect(lines[n - 1], `citation [${n}] matches source ${n}`).toContain(HITS[n - 1].url);
    }
  });

  it('never writes the raw, unquoted resume contact block', async () => {
    const { body } = await generateAndFetchMarkdown();

    // The pipeline quotes bullets and the employer heading; it must never reproduce
    // the name/contact lines it had no reason to quote. Markdown has no HTML
    // escaping to hide behind, so this is the stricter of the two renderings.
    expect(body).not.toContain(CONTACT_LINE);
    expect(body).not.toContain(CONTACT_NAME);
  });
});

// ---------------------------------------------------------------------------
// The two renderings of one document
// ---------------------------------------------------------------------------

describe('end to end: markdown and HTML describe the same document', () => {
  it('contains the questions and STAR talking points in both renderings', async () => {
    const token = await submitAndCaptureToken();
    const body = await (await fetchMarkdown(token)).text();
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ token }) }));

    // Containment on key strings, not a full snapshot: the two renderers are
    // deliberately different artifacts (headings, escaping, link syntax all
    // differ), and pinning them byte-for-byte would pin formatting, not content.
    for (const needle of SHARED_STRINGS) {
      expect(body, `markdown is missing ${JSON.stringify(needle)}`).toContain(needle);
      expect(html, `HTML is missing ${JSON.stringify(needle)}`).toContain(needle);
    }

    // Each renderer words its question section its own way; both must have one.
    expect(body).toContain('## Questions');
    expect(html).toContain('Likely questions');

    // The source list is the same list in both, in the same order.
    const markdownSources = sourceLines(body);
    const htmlSources = html.slice(html.lastIndexOf('>Sources<'));
    HITS.forEach((hit, index) => {
      expect(markdownSources[index]).toContain(hit.url);
      expect(htmlSources, `HTML source ${index + 1}`).toContain(`href="${hit.url}"`);
    });
  });

  it('points the HTML page at the markdown URL it was just fetched from', async () => {
    const token = await submitAndCaptureToken();
    const html = renderToStaticMarkup(await Page({ params: Promise.resolve({ token }) }));

    expect(html).toContain(`href="/doc/${token}/markdown"`);
    // And that URL is the one the route actually serves.
    const response = await fetchMarkdown(token);
    expect(response.status).toBe(200);
  });
});

// ---------------------------------------------------------------------------
// Unknown and malformed tokens
// ---------------------------------------------------------------------------

describe('end to end: markdown for a token that names no document', () => {
  it('404s an unknown token that is still a valid UUID v4', async () => {
    expect(fakes.rows.has(UNKNOWN_TOKEN)).toBe(false);

    const response = await fetchMarkdown(UNKNOWN_TOKEN);

    expect(response.status).toBe(404);
    const body = await response.text();
    expect(body).not.toContain('## Sources');
    expect(body).not.toContain(COMPANY);
  });

  it('404s a malformed token without ever querying the database', async () => {
    fakes.query.mockClear();

    const response = await fetchMarkdown('not-a-uuid');

    expect(response.status).toBe(404);
    // A malformed token is rejected before the store is consulted at all, so this
    // endpoint cannot be used to probe which tokens exist.
    expect(fakes.query).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// A failing store
// ---------------------------------------------------------------------------

describe('end to end: the store fails while serving markdown', () => {
  it('500s with a fixed message and leaks nothing about the failure', async () => {
    const token = await submitAndCaptureToken();

    // Shaped like a real driver failure: a connection string and a driver message.
    // Neither may reach the response — this endpoint is unauthenticated, so its
    // error bodies are public.
    fakes.query.mockRejectedValueOnce(
      new Error('connect ECONNREFUSED 127.0.0.1:5432 postgres://prep:secret@localhost/prepdocs'),
    );

    const response = await fetchMarkdown(token);

    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toBe('Could not load prep doc.');

    for (const leak of [
      'ECONNREFUSED',
      'postgres://',
      'secret',
      '5432',
      'Error',
      'stack',
      COMPANY,
      'SELECT',
    ]) {
      expect(body, `the error body leaked ${JSON.stringify(leak)}`).not.toContain(leak);
    }
  });
});

// ---------------------------------------------------------------------------
// No search provider
// ---------------------------------------------------------------------------

describe('end to end: no search provider available', () => {
  it('still serves markdown, says there are no sources, and invents no facts', async () => {
    fakes.getSearchProvider.mockReturnValue(null);

    const { response, body } = await generateAndFetchMarkdown();

    expect(response.status).toBe(200);

    // The document is still produced and still names the role and company.
    expect(body).toContain(`Interview prep: ${ROLE} at ${COMPANY}`);

    // The Sources section is present and honest about there being nothing. The
    // wording is the serializer's own, so the two renderings agree.
    expect(body).toContain('## Sources');
    expect(body).toContain(NO_SOURCES_MESSAGE);
    expect(sourceLines(body)).toHaveLength(0);

    // Nothing from the (unused) search hits leaked in, and no source was invented.
    for (const phrase of RESEARCH_ONLY_PHRASES) {
      expect(body, `invented fact: ${JSON.stringify(phrase)}`).not.toContain(phrase);
    }
    expect(body).not.toContain('example.com');

    // Questions and talking points still exist — they are grounded in the resume,
    // which was supplied, rather than in research, which was not.
    expect(body).toContain('## Questions');
    expect(body).toContain('Cut warehouse dwell time by 32%');
    expect(body).toContain('Situation:');
  });

  it('says so in the research status line rather than substituting a summary', async () => {
    fakes.getSearchProvider.mockReturnValue(null);

    const { body } = await generateAndFetchMarkdown();

    // `provider_unavailable` is a distinct, honest outcome — not "this company has
    // no public information". The status line carries it through to the export.
    //
    // `_` is markdown-significant, so the serializer escapes it (`escapeInline`);
    // the assertion is against the bytes it actually writes, not the raw enum.
    expect(body).toContain('Research status: no\\_info (reason: provider\\_unavailable)');

    // The reason is stated, and the notes spell out that it is not a claim about
    // the company — the one thing a reader must not misread.
    expect(body).toContain('This is not a claim that the company has no public information.');
  });
});
