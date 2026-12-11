/**
 * Wikipedia provider — the keyless fallback for the research step (WAY-121).
 *
 * Both endpoints below were verified against the live API while planning this
 * issue (see RESEARCH in the issue):
 *
 *   - discovery (MediaWiki Action API, no key):
 *     `GET https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=<q>&srlimit=5&format=json`
 *     → `query.search[] = { ns, title, pageid, size, wordcount, snippet, timestamp }`
 *     (the `snippet` carries `<span class="searchmatch">` markup; we do not use it)
 *   - detail (Wikimedia REST API, no key):
 *     `GET https://en.wikipedia.org/api/rest_v1/page/summary/<title>`
 *     → `{ type, title, description, extract, content_urls.desktop.page, ... }`
 *
 * Documented caveats, both load-bearing here:
 *
 *   - The Wikimedia APIs catalog marks the REST API (`/api/rest_v1/`) as status
 *     "Unclear" (RESTBase is being deprecated). It is wrapped entirely inside this
 *     file so a swap to the Active MediaWiki REST API (`/w/rest.php/v1/`) — or to
 *     `https://api.wikimedia.org/core/v1/wikipedia/en/search/page` — is a
 *     single-file change.
 *   - The User-Agent policy (https://foundation.wikimedia.org/wiki/Policy:User-Agent_policy)
 *     has REQUIRED a meaningful User-Agent since 2010-02-15; generic strings such as
 *     `curl` or `python-requests/x` get HTTP 403. Hence `USER_AGENT` below.
 *   - API etiquette (https://www.mediawiki.org/wiki/API:Etiquette) asks that requests
 *     be issued in series, not in parallel. Every request here is a sequential await.
 *   - A disambiguation page is a real HTTP 200 response whose `type` is
 *     `"disambiguation"` and whose `extract` reads like `"STR, StR, Str or str may
 *     refer to:"`. Observed for the issue's own trigger case, company "STR". This
 *     provider passes that text through unchanged; `research.ts` is what recognises
 *     the pattern and downgrades the run to `status: 'ambiguous'`. It is deliberately
 *     NOT silently reworded or dropped here, because dropping it would turn a real
 *     ambiguity into a false "no information found".
 *
 * Wikipedia has no news index, so `topic`/`timeRange` on a query are ignored. Summary
 * responses carry no publication date, so every hit here has `publishedDate: null` —
 * which keeps the `recentInfo` bucket empty for this provider rather than dating
 * anything to "now" (the issue forbids substituting today's date).
 */

import type { SearchHit, SearchProvider, SearchQuery } from '../search-provider';
import { SearchError } from '../search-provider';

const PROVIDER_NAME = 'wikipedia';
const ACTION_ENDPOINT = 'https://en.wikipedia.org/w/api.php';
const SUMMARY_ENDPOINT = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
const TIMEOUT_MS = 8000;

/**
 * Required by the Wikimedia User-Agent policy and NOT a secret. Format follows
 * `<client name>/<version> (<contact information>)`.
 */
const USER_AGENT = 'interview-prep/0.1 (https://github.com/dev-woc/interview-prep)';

/** A page title that exists but carries no usable prose is not evidence. */
type SummaryResponse = {
  type?: unknown;
  title?: unknown;
  description?: unknown;
  extract?: unknown;
  content_urls?: { desktop?: { page?: unknown } };
};

type SearchResponse = {
  query?: { search?: Array<{ title?: unknown }> };
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/** Join the two human-readable fields of a summary, skipping whichever is missing. */
function composeSnippet(description: string, extract: string): string {
  const parts = [description.trim(), extract.trim()].filter((part) => part.length > 0);
  return parts.join(' ');
}

export class WikipediaProvider implements SearchProvider {
  readonly name = PROVIDER_NAME;

  async search(query: SearchQuery): Promise<SearchHit[]> {
    const titles = await this.#discoverTitles(query);
    const hits: SearchHit[] = [];
    // Sequential, per Wikimedia API etiquette.
    for (const title of titles) {
      const hit = await this.#summarize(title);
      if (hit) hits.push(hit);
    }
    return hits;
  }

  /** Action API search → the top page titles for the query. */
  async #discoverTitles(query: SearchQuery): Promise<string[]> {
    const limit = Math.max(1, Math.min(query.maxResults ?? 5, 5));
    const url = `${ACTION_ENDPOINT}?action=query&list=search&srsearch=${encodeURIComponent(
      query.query,
    )}&srlimit=${limit}&format=json`;

    const payload = await this.#getJson<SearchResponse>(url, 'search');
    const results = payload.query?.search;
    if (!Array.isArray(results)) return [];

    const titles: string[] = [];
    for (const result of results) {
      const title = asString(result?.title).trim();
      if (title.length > 0) titles.push(title);
    }
    return titles;
  }

  /**
   * REST summary for one title. Any non-200 is treated as "no evidence" rather than
   * content — an unknown title returns HTTP 404, and we never guess around it.
   */
  async #summarize(title: string): Promise<SearchHit | null> {
    const url = `${SUMMARY_ENDPOINT}${encodeURIComponent(title.replace(/ /g, '_'))}`;

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SearchError(PROVIDER_NAME, 'network error or timeout');
    }
    // 404 (unknown title) and every other non-200 mean "no evidence here".
    if (!response.ok) return null;

    let payload: SummaryResponse;
    try {
      payload = (await response.json()) as SummaryResponse;
    } catch {
      throw new SearchError(PROVIDER_NAME, 'malformed JSON response');
    }

    // `content_urls.desktop.page` is the canonical URL. If it is absent we drop the
    // hit rather than constructing a URL ourselves — no invented URLs, ever.
    const pageUrl = asString(payload.content_urls?.desktop?.page);
    if (!pageUrl) return null;

    const snippet = composeSnippet(asString(payload.description), asString(payload.extract));
    if (snippet.length === 0) return null;

    return {
      title: asString(payload.title) || title,
      url: pageUrl,
      snippet,
      // A summary has no publication date. The search API's `timestamp` is the last
      // revision time, NOT a publication date, so it is deliberately not used here.
      publishedDate: null,
    };
  }

  async #getJson<T>(url: string, label: string): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new SearchError(PROVIDER_NAME, 'network error or timeout');
    }
    if (!response.ok) {
      throw new SearchError(PROVIDER_NAME, `${label} HTTP ${response.status}`, response.status);
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new SearchError(PROVIDER_NAME, 'malformed JSON response');
    }
  }
}
