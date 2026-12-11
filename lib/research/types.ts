/**
 * Shared types for the company/role research step (WAY-121).
 *
 * Design rule: this step is EXTRACTIVE, not generative. Every `ResearchFact.text`
 * is a verbatim excerpt of the snippet of the source it cites. Nothing here is
 * ever paraphrased, summarized, or completed from model knowledge, and there is
 * no LLM call in this module.
 */

/** A single retrieved web page that backs the research result. */
export type ResearchSource = {
  /** Page title as returned by the search provider. */
  title: string;
  /** Always a real, absolute http(s) URL. */
  url: string;
  /** The verbatim excerpt retrieved for this page (HTML stripped, whitespace collapsed). */
  snippet: string;
  /** ISO-8601 publication date if the provider supplied one, otherwise null. */
  publishedDate: string | null;
};

/**
 * One factual claim, copied verbatim out of a retrieved snippet.
 *
 * Invariant enforced at runtime by `researchCompanyRole`:
 * `sources[sourceIndex].snippet.includes(text)`.
 */
export type ResearchFact = {
  /** Verbatim excerpt of `sources[sourceIndex].snippet` — never reworded. */
  text: string;
  /** Index into `ResearchResult.sources`. */
  sourceIndex: number;
};

/**
 * Outcome of a research run.
 *
 * - `ok`        — at least one relevant source was found and facts were extracted.
 * - `no_info`   — nothing usable was found. See `reason` to distinguish
 *                 "search found nothing" from "search failed" from "no provider".
 * - `ambiguous` — the evidence points at several unrelated entities, so no
 *                 company description can be asserted.
 */
export type ResearchStatus = 'ok' | 'no_info' | 'ambiguous';

/** Why a run produced no usable information. Never claims the company does not exist. */
export type NoInfoReason =
  /** The search ran successfully and returned no relevant hits. */
  | 'no_results'
  /** The search itself failed (network error, non-2xx, timeout). */
  | 'search_failed'
  /** No search provider is configured/available in this environment. */
  | 'provider_unavailable';

/** The full result of researching one company + role pair. */
export type ResearchResult = {
  company: string;
  role: string;
  status: ResearchStatus;
  /** Present only when `status === 'no_info'`. */
  reason?: NoInfoReason;
  /** What the company does. */
  whatTheyDo: ResearchFact[];
  /** Recent news, only from sources with a non-null `publishedDate`. */
  recentInfo: ResearchFact[];
  /** Likely responsibilities / focus areas for the role. */
  roleFocus: ResearchFact[];
  /** Every entry has a real URL; empty whenever `status !== 'ok'`. */
  sources: ResearchSource[];
  /** The exact queries issued, in order, so a reviewer can audit the run. */
  queries: string[];
  /** Human-readable explanation. Always non-empty. */
  notes: string[];
};
