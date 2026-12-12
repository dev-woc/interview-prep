/**
 * `GET /doc/<token>/markdown` — the prep doc as markdown (WAY-124).
 *
 * The same stored document `/doc/<token>` renders as HTML, served as
 * `text/markdown` so it can be pasted into a note, a chat window, or a gist. The
 * HTML page links here as the relative href `/doc/<token>/markdown`.
 *
 * ## Why this is a route handler and not a page
 *
 * The body has to be markdown *bytes*, not a React tree wrapped in HTML. A page
 * would have to smuggle the text through a `<pre>` or a client component and the
 * response would still be HTML. A route handler returns the string as-is.
 *
 * ## Token handling
 *
 * The token is the same UUID v4 bearer capability the page uses, and the lookup is
 * the same call (`getPrepDocByToken`), so this route cannot diverge from the page
 * on what a token means:
 *
 * - An unknown, malformed, or non-UUID token is a 404 with a plain-text body.
 *   `getPrepDocByToken` rejects a malformed token *before* it queries, so a 404
 *   here is not evidence that the database was consulted — the route cannot be
 *   used to probe which tokens exist.
 * - A database or configuration failure is a 500 with a fixed, generic message.
 *   No stack trace, no driver message, no connection string: this endpoint is
 *   unauthenticated, so its error bodies are public.
 *
 * ## Headers
 *
 * - `X-Robots-Tag: noindex` — the page sets `robots: { index: false }`; the same
 *   rule has to be stated here, because a route handler emits no metadata and the
 *   markdown would otherwise be indexable independently of the page.
 * - `Cache-Control: private, no-store` — a capability URL must not sit in a shared
 *   cache, and the doc can be revoked.
 *
 * Nothing here logs. The document quotes raw resume lines, so no error path may
 * put a message — which could carry a driver's rendering of the query or the row —
 * anywhere but the fixed generic string.
 */

import { getPrepDocByToken } from '@/lib/prep-docs';
import { prepDocToMarkdown } from '@/lib/prep-doc-markdown';

/** This route must never be prerendered: the doc is per-token and revocable. */
export const dynamic = 'force-dynamic';

/** Shown for every failure. Says nothing about why, so it leaks nothing. */
const GENERIC_ERROR = 'Could not load prep doc.';

const NOT_FOUND_BODY =
  'Not found. This prep doc link is invalid or has expired.';

const MARKDOWN_HEADERS = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'X-Robots-Tag': 'noindex',
  'Cache-Control': 'private, no-store',
} as const;

function textResponse(body: string, status: number): Response {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Robots-Tag': 'noindex' },
  });
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;

  let doc;
  try {
    // Reused verbatim from the HTML page: one lookup, one definition of "this
    // token names a document". A malformed token returns null without a query.
    doc = await getPrepDocByToken(token);
  } catch {
    // A database or configuration error (e.g. `getPool()` with no DATABASE_URL).
    // Deliberately swallowed rather than logged: the thrown value can carry
    // connection details, and this endpoint is unauthenticated.
    return textResponse(GENERIC_ERROR, 500);
  }

  if (!doc) return textResponse(NOT_FOUND_BODY, 404);

  return new Response(prepDocToMarkdown(doc.content), {
    status: 200,
    headers: MARKDOWN_HEADERS,
  });
}
