/**
 * `/doc/<token>` — the shareable prep doc route (WAY-124).
 *
 * The token is a random UUID that acts as a bearer capability: anyone holding the
 * link can read the doc, and no account is needed (PRD §Milestones 6/7). Two
 * consequences shape this file:
 *
 * 1. The page must never be indexed. `robots: { index: false, follow: false }` is
 *    emitted on every response, including the not-found case (Next injects a
 *    noindex tag for `notFound()` too, but we do not rely on that alone).
 * 2. An invalid or unknown token is indistinguishable from any other invalid
 *    token — `notFound()` returns the same 404 either way, so the route cannot be
 *    used to probe which tokens exist.
 *
 * `generateMetadata` reuses the same lookup as the page render. `getPrepDocByToken`
 * is a single indexed query and React memoizes the duplicate call within a request,
 * so this does not double the database round trips in practice.
 */

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getPrepDocByToken } from '@/lib/prep-docs';
import { PrepDocView } from '@/components/PrepDocView';

const NOINDEX: Metadata['robots'] = { index: false, follow: false };

export async function generateMetadata(props: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await props.params;
  const doc = await getPrepDocByToken(token);
  if (!doc) {
    return { title: 'Prep doc not found', robots: NOINDEX };
  }
  return {
    // Rendered through the root layout's `%s · Interview Prep` template.
    title: `${doc.content.role} at ${doc.content.company} — prep doc`,
    robots: NOINDEX,
  };
}

export default async function Page(props: { params: Promise<{ token: string }> }) {
  const { token } = await props.params;
  const doc = await getPrepDocByToken(token);
  if (!doc) notFound();
  // Relative, so the link keeps working behind any proxy or alternate host the
  // page itself is served from. The route is owned by the markdown export change;
  // this page only has to point at it.
  return <PrepDocView doc={doc} markdownHref={`/doc/${token}/markdown`} />;
}
