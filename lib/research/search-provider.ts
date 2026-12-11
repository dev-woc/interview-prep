/**
 * The injectable search seam for the research step (WAY-121).
 *
 * Everything that talks to the network sits behind `SearchProvider`, so tests can
 * inject a fake and never touch the network. No production code calls `search`
 * through a module-level singleton that a test cannot replace.
 *
 * SECURITY: the Tavily key is read ONLY from `process.env.TAVILY_API_KEY`, at call
 * time (never at module load), and is never logged, never echoed in an error
 * message, and never embedded in a request body. See `providers/tavily.ts`.
 */

import { WikipediaProvider } from './providers/wikipedia';
import { TavilyProvider } from './providers/tavily';

/** A single search request. */
export type SearchQuery = {
  query: string;
  maxResults?: number;
  topic?: 'general' | 'news';
  timeRange?: 'day' | 'week' | 'month' | 'year';
};

/** One search result, normalized across providers. */
export type SearchHit = {
  title: string;
  url: string;
  snippet: string;
  publishedDate: string | null;
};

/** The interface a search backend must implement. */
export type SearchProvider = {
  name: string;
  search(query: SearchQuery): Promise<SearchHit[]>;
};

/**
 * Thrown when a search request fails at the transport or HTTP level.
 *
 * The message intentionally names only the provider and HTTP status — never the
 * API key, the request body, or any response body that might echo one back.
 */
export class SearchError extends Error {
  readonly provider: string;
  readonly status?: number;

  constructor(provider: string, message: string, status?: number) {
    super(`[${provider}] search failed: ${message}`);
    this.name = 'SearchError';
    this.provider = provider;
    this.status = status;
  }
}

/** Name of the env var that enables the Tavily provider. Documented, not a secret. */
export const TAVILY_API_KEY_ENV = 'TAVILY_API_KEY';

/**
 * Returns the configured search provider.
 *
 * Resolved at CALL time, never at module load, so importing this module in an
 * environment without `TAVILY_API_KEY` does not throw. Falls back to the keyless
 * Wikipedia provider when no key is configured.
 */
export function getSearchProvider(): SearchProvider {
  const apiKey = process.env[TAVILY_API_KEY_ENV];
  if (typeof apiKey === 'string' && apiKey.trim().length > 0) {
    return new TavilyProvider(apiKey.trim());
  }
  return new WikipediaProvider();
}
