/**
 * Tavily Search API provider (WAY-121).
 *
 * API reference: https://docs.tavily.com/documentation/api-reference/endpoint/search
 *   - `POST https://api.tavily.com/search`
 *   - auth header exactly `Authorization: Bearer <key>`
 *   - request: `query` (required), `search_depth`, `max_results`, `topic`,
 *     `time_range`, `include_published_date`
 *   - response top level: `query`, `answer`, `images`, `results`, `response_time`,
 *     `request_id`
 *   - each `results[]`: `title`, `url`, `content`, `score`, `published_date`, ...
 *   - error codes: 400 invalid request, 401 bad key, 422 validation,
 *     429 rate limited, 432 plan limit, 433 PAYG limit, 434 flex capacity, 500 server
 *
 * The provider is constructed with the API key explicitly so the key never has to
 * be read from the environment anywhere near the request-building code, and is
 * never logged or included in an error message.
 */

import type { SearchHit, SearchProvider, SearchQuery } from '../search-provider';
import { SearchError } from '../search-provider';

const ENDPOINT = 'https://api.tavily.com/search';
const PROVIDER_NAME = 'tavily';
const TIMEOUT_MS = 8000;

/** Shape of the raw Tavily response, as far as we depend on it. */
type TavilyResponse = {
  results?: Array<{
    title?: unknown;
    url?: unknown;
    content?: unknown;
    published_date?: unknown;
  }>;
};

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export class TavilyProvider implements SearchProvider {
  readonly name = PROVIDER_NAME;
  readonly #apiKey: string;

  constructor(apiKey: string) {
    this.#apiKey = apiKey;
  }

  async search(query: SearchQuery): Promise<SearchHit[]> {
    const body: Record<string, unknown> = {
      query: query.query,
      max_results: query.maxResults ?? 5,
      search_depth: 'basic',
      include_published_date: true,
    };
    if (query.topic) body.topic = query.topic;
    if (query.timeRange) body.time_range = query.timeRange;

    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: {
          // The key is placed directly in the auth header and nowhere else.
          Authorization: `Bearer ${this.#apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        // Live per-request research; no persistent company cache (PRD data-sources rule).
        cache: 'no-store',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      // Message names no key material — a thrown fetch error can embed the URL only.
      throw new SearchError(PROVIDER_NAME, 'network error or timeout');
    }

    if (!response.ok) {
      // Deliberately do NOT read or include the response body.
      throw new SearchError(PROVIDER_NAME, `HTTP ${response.status}`, response.status);
    }

    let payload: TavilyResponse;
    try {
      payload = (await response.json()) as TavilyResponse;
    } catch {
      throw new SearchError(PROVIDER_NAME, 'malformed JSON response');
    }

    const results = payload.results;
    // A zero-result query is unverified: treat both a missing key and an empty
    // array as "no hits", never as an error.
    if (!Array.isArray(results)) return [];

    const hits: SearchHit[] = [];
    for (const result of results) {
      if (!result || typeof result !== 'object') continue;
      const url = asString(result.url);
      const title = asString(result.title);
      const snippet = asString(result.content);
      // A hit without a URL or any text is not usable evidence.
      if (url.length === 0 || (title.length === 0 && snippet.length === 0)) continue;
      const publishedDate = asString(result.published_date);
      hits.push({
        title,
        url,
        snippet,
        publishedDate: publishedDate.length > 0 ? publishedDate : null,
      });
    }
    return hits;
  }
}
