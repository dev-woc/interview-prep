/**
 * `POST /api/research` — research a company + role (WAY-121).
 *
 * Request body: `{ "company": string, "role": string }`
 * Response:     200 with a `ResearchResult`, or 400 with `{ "error": string }`.
 *
 * The route is a thin transport wrapper: it validates the input, resolves the
 * provider, and delegates. All the grounding logic lives in `@/lib/research/research`.
 * Next.js 16 route-handler conventions apply: the handler takes a Web `Request` and
 * reads its body with `await request.json()`; no `bodyParser` config is needed.
 */

import { researchCompanyRole } from '@/lib/research/research';
import type { ResearchInput } from '@/lib/research/research';
import { getSearchProvider } from '@/lib/research/search-provider';

/**
 * This route must never be statically prerendered (Next.js 16 would otherwise run a
 * fetch once at build time), and the research must be fetched live per request.
 * Not supported when Cache Components is enabled, which this app does not use.
 */
export const dynamic = 'force-dynamic';

function isValidField(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function errorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse('Request body must be valid JSON.', 400);
  }

  if (typeof body !== 'object' || body === null) {
    return errorResponse('Request body must be a JSON object with "company" and "role".', 400);
  }

  const { company, role } = body as Record<string, unknown>;
  if (!isValidField(company) || !isValidField(role)) {
    return errorResponse('Both "company" and "role" are required and must be non-empty strings.', 400);
  }

  const input: ResearchInput = { company, role };
  // `getSearchProvider()` is resolved here, at request time, and passes the provider
  // in explicitly so the research step has no module-level singleton to fall back on.
  const result = await researchCompanyRole(input, getSearchProvider());

  return Response.json(result);
}
