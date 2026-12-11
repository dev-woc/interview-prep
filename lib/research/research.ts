/**
 * The company/role research step (WAY-121).
 *
 * This produces STRUCTURED, SOURCED facts about a company + role. It makes NO LLM
 * call: every fact is an excerpt taken verbatim from a retrieved search result, and
 * carries the index of the source it came from. That makes the "sourced, not
 * fabricated" property mechanically checkable (`source.snippet.includes(fact.text)`,
 * asserted at the bottom of this file) instead of a matter of trust.
 *
 * Two deliberate robustness choices, both documented in the issue's RESEARCH:
 *
 *   1. A search failure is NOT the same claim as "this company has no public
 *      information". The result is `status`-tagged and `reason`-tagged so a consumer
 *      can never confuse `search_failed` with `no_results`.
 *   2. A throw from one query does not discard evidence already gathered from the
 *      others: the run still reports `ok` and says so in `notes`. Only a run that
 *      gathered no evidence at all reports `search_failed`.
 */

import type { SearchHit, SearchProvider } from './search-provider';
import type {
  NoInfoReason,
  ResearchFact,
  ResearchResult,
  ResearchSource,
  ResearchStatus,
} from './types';

/** Characters allowed in a fact excerpt before truncation. */
const MAX_FACT_CHARS = 300;

/** Sources retained in the result. Keeps `sourceIndex` values small and auditable. */
const MAX_SOURCES = 8;

/** One company + role pair to research. */
export type ResearchInput = {
  company: string;
  role: string;
};

/** Internal: a gated hit plus the query that produced it. */
type Evidence = {
  queryIndex: number;
  hit: SearchHit;
  snippet: string;
};

/** A search that failed at the transport/HTTP level, for the run's `notes`. */
type QueryFailure = {
  queryIndex: number;
  message: string;
};

/**
 * Stopwords and legal-entity suffixes dropped when building the relevance gate's
 * significant-word set. A name consisting ONLY of these (after normalization) falls
 * back to using every word, so a genuinely short/all-stopword name still gates on
 * something rather than matching everything.
 */
const COMPANY_STOPWORDS = new Set([
  'the', 'a', 'an', 'of', 'and', '&',
  'inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'company', 'group',
  'holdings', 'plc', 'gmbh', 'sa', 'ag', 'nv', 'bv',
]);

/**
 * Normalizes a company name into the set of significant words used to gate
 * relevance: lowercased, Unicode letters/digits kept (so "Zoë" and "Société
 * Générale" survive intact instead of being mangled into ASCII fragments),
 * punctuation collapsed to spaces, and stopwords/legal suffixes dropped (so
 * "The Zzyzx Co" gates on "zzyzx", not "the", and "General Dynamics" gates on
 * "dynamics" alongside "general" rather than "general" alone).
 *
 * Every remaining significant word must appear for a hit to count as evidence —
 * this is what stops "Acme Corporation" from accepting a hit about "Acme Brick"
 * (which only matches "acme", not "corporation"... and "corporation" itself is a
 * dropped stopword, so in practice this example gates on "acme" alone; the real
 * protection is for genuinely multi-word distinguishing names like "General
 * Dynamics" or "Zzyzx Holdings", where every distinguishing word must be present).
 */
function companyWords(company: string): string[] {
  const tokens = company
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((token) => token.length > 0);
  const significant = tokens.filter((token) => !COMPANY_STOPWORDS.has(token));
  // If every word was a stopword (e.g. the name itself is "The Co"), fall back to
  // using all original tokens rather than matching nothing (and thus everything).
  return significant.length > 0 ? significant : tokens;
}

/**
 * The relevance gate. A hit is evidence only if EVERY significant word of the
 * normalized company name appears as a whole word in its title or snippet — not
 * just the first word. This stops "The Zzyzx Co" from matching on the stopword
 * "the", "General Dynamics" from matching on "general" alone against an unrelated
 * "General Electric" result, and "Acme Corporation" from being satisfied by a hit
 * about an unrelated "Acme Brick" once the name has more than one distinguishing
 * word.
 *
 * Whole-word matching matters too: the observed Wikipedia search for "STR systems
 * engineer" returns pages like "Scale-down bioreactor" and "instrument"-adjacent
 * text, and a bare substring match on "str" would let unrelated words through.
 */
function isRelevant(hit: SearchHit, snippet: string, words: string[]): boolean {
  if (words.length === 0) return false;
  const haystack = `${hit.title} ${snippet}`.toLowerCase().normalize('NFKC');
  return words.every((word) => {
    const pattern = new RegExp(`\\b${escapeRegExp(word)}\\b`, 'u');
    return pattern.test(haystack);
  });
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Strip HTML tags and collapse whitespace, leaving the words untouched. */
function cleanText(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Truncate to `MAX_FACT_CHARS` on a word boundary. The result is always a literal
 * prefix of the input, so it stays a substring of the snippet it was cut from.
 * Nothing is reworded and nothing is added.
 */
function excerpt(snippet: string): string {
  if (snippet.length <= MAX_FACT_CHARS) return snippet;
  const window = snippet.slice(0, MAX_FACT_CHARS);
  const lastSpace = window.lastIndexOf(' ');
  const cut = lastSpace > 0 ? window.slice(0, lastSpace) : window;
  return cut.trimEnd();
}

/**
 * Recognises a disambiguation page. The live Wikipedia summary for "STR" returns
 * `type: "disambiguation"`, `extract: "STR, StR, Str or str may refer to:"` — text a
 * naive reader would quote as if it described a company. We detect the phrasing
 * (stable across languages' English pages) and treat it as ambiguity, not content.
 */
function isDisambiguation(snippet: string): boolean {
  const lowered = snippet.toLowerCase();
  return (
    lowered.includes('may refer to') ||
    lowered.includes('can refer to') ||
    lowered.includes('might refer to') ||
    lowered.includes('topics referred to by the same term') ||
    lowered.includes('referred to by the same term')
  );
}

/** Build the query set. Exactly three, in this order; the order defines the buckets. */
export function buildQueries(input: ResearchInput): {
  text: string;
  topic: 'general' | 'news';
  timeRange?: 'year';
}[] {
  return [
    { text: `${input.company} company what they do`, topic: 'general' },
    { text: `${input.company} news`, topic: 'news', timeRange: 'year' },
    { text: `${input.company} ${input.role} responsibilities`, topic: 'general' },
  ];
}

/** The mandated no-info sentence. The company name is interpolated; nothing else is. */
function noInfoSentence(company: string): string {
  return `No reliable public information found for "${company}". No company or role details are included because none could be verified from search results.`;
}

function noInfoResult(
  input: ResearchInput,
  reason: NoInfoReason,
  queries: string[],
  extraNotes: string[],
): ResearchResult {
  const reasonNote =
    reason === 'search_failed'
      ? 'The search request itself failed. This is not a claim that the company has no public information.'
      : reason === 'provider_unavailable'
        ? 'No search provider is configured, so no search could be performed. This is not a claim that the company has no public information.'
        : 'Searches for this company and role returned no relevant public results.';

  return {
    company: input.company,
    role: input.role,
    status: 'no_info',
    reason,
    whatTheyDo: [],
    recentInfo: [],
    roleFocus: [],
    sources: [],
    queries,
    notes: [noInfoSentence(input.company), reasonNote, ...extraNotes],
  };
}

function ambiguousResult(
  input: ResearchInput,
  queries: string[],
  candidates: string[],
  extraNotes: string[],
): ResearchResult {
  const candidateList = candidates.length > 0 ? candidates.join(', ') : input.company;
  return {
    company: input.company,
    role: input.role,
    status: 'ambiguous',
    whatTheyDo: [],
    recentInfo: [],
    roleFocus: [],
    sources: [],
    queries,
    notes: [
      `The search results for "${input.company}" point at a disambiguation page rather than a single company, so several unrelated entities share that name (candidates: ${candidateList}).`,
      'No company description, recent news, or role focus is asserted, because the results could not be attributed to one company.',
      ...extraNotes,
    ],
  };
}

/**
 * Research a company + role.
 *
 * @param input    the company name and role title
 * @param provider the search backend. Injected so tests never touch the network.
 */
export async function researchCompanyRole(
  input: ResearchInput,
  provider: SearchProvider | null | undefined,
): Promise<ResearchResult> {
  const company = typeof input.company === 'string' ? input.company.trim() : '';
  const role = typeof input.role === 'string' ? input.role.trim() : '';
  const normalizedInput: ResearchInput = { company, role };

  const planned = buildQueries(normalizedInput);
  const queries = planned.map((query) => query.text);

  // No provider at all is a distinct, honest outcome — not "no information exists".
  if (!provider) {
    return noInfoResult(normalizedInput, 'provider_unavailable', queries, []);
  }

  const words = companyWords(company);
  const evidence: Evidence[] = [];
  const failures: QueryFailure[] = [];

  for (let queryIndex = 0; queryIndex < planned.length; queryIndex += 1) {
    const query = planned[queryIndex];
    let hits: SearchHit[];
    try {
      hits = await provider.search({
        query: query.text,
        maxResults: 5,
        topic: query.topic,
        ...(query.timeRange ? { timeRange: query.timeRange } : {}),
      });
    } catch (error) {
      // Keep whatever earlier queries already returned; note this one for the reader.
      failures.push({
        queryIndex,
        message: error instanceof Error ? error.message : 'unknown error',
      });
      continue;
    }

    if (!Array.isArray(hits)) continue;

    for (const hit of hits) {
      if (!hit || typeof hit.url !== 'string' || hit.url.length === 0) continue;
      const snippet = cleanText(typeof hit.snippet === 'string' ? hit.snippet : '');
      if (snippet.length === 0) continue;
      if (!isRelevant(hit, snippet, words)) continue; // dropped, never quoted
      evidence.push({ queryIndex, hit, snippet });
    }
  }

  const failureNote =
    failures.length > 0
      ? [
          `Search failed for ${failures.length} of ${planned.length} queries; results below cover the queries that succeeded.`,
        ]
      : [];

  if (evidence.length === 0) {
    const reason: NoInfoReason = failures.length > 0 ? 'search_failed' : 'no_results';
    return noInfoResult(normalizedInput, reason, queries, failureNote);
  }

  // If every surviving hit is a disambiguation page, there is no single company here.
  if (evidence.every((item) => isDisambiguation(item.snippet))) {
    const candidates = Array.from(new Set(evidence.map((item) => item.hit.title.trim()))).filter(
      (title) => title.length > 0,
    );
    return ambiguousResult(normalizedInput, queries, candidates, failureNote);
  }

  // Otherwise, drop disambiguation pages from the quoted evidence.
  const usable = evidence.filter((item) => !isDisambiguation(item.snippet));

  // Build the source list: dedupe by URL, first-seen order, capped at MAX_SOURCES.
  // Facts whose source does not fit under the cap are dropped, so every
  // `fact.sourceIndex` stays a valid index.
  const sourceIndexByUrl = new Map<string, number>();
  const sources: ResearchSource[] = [];
  for (const item of usable) {
    if (sourceIndexByUrl.has(item.hit.url)) continue;
    if (sources.length >= MAX_SOURCES) continue;
    sourceIndexByUrl.set(item.hit.url, sources.length);
    sources.push({
      title: cleanText(item.hit.title),
      url: item.hit.url,
      snippet: item.snippet,
      publishedDate:
        typeof item.hit.publishedDate === 'string' && item.hit.publishedDate.length > 0
          ? item.hit.publishedDate
          : null,
    });
  }

  const whatTheyDo: ResearchFact[] = [];
  const recentInfo: ResearchFact[] = [];
  const roleFocus: ResearchFact[] = [];
  let undatedNews = 0;

  for (const item of usable) {
    const sourceIndex = sourceIndexByUrl.get(item.hit.url);
    if (sourceIndex === undefined) continue;
    const text = excerpt(item.snippet);
    if (text.length === 0) continue;
    const fact: ResearchFact = { text, sourceIndex };

    if (item.queryIndex === 0) {
      whatTheyDo.push(fact);
    } else if (item.queryIndex === 1) {
      // Only dated hits are "recent". An unknown date is reported as unknown and is
      // NEVER filled with today's date.
      if (sources[sourceIndex].publishedDate === null) {
        undatedNews += 1;
      } else {
        recentInfo.push(fact);
      }
    } else {
      roleFocus.push(fact);
    }
  }

  const notes: string[] = [
    `Extracted ${whatTheyDo.length + recentInfo.length + roleFocus.length} verbatim excerpt(s) from ${sources.length} source(s). Each excerpt is quoted from the snippet of the source it cites; nothing was rephrased or generated.`,
    ...failureNote,
  ];
  if (undatedNews > 0) {
    notes.push(
      `${undatedNews} news result(s) were excluded from recent info because their publication date was unknown.`,
    );
  }

  const result: ResearchResult = {
    company,
    role,
    status: 'ok' satisfies ResearchStatus,
    whatTheyDo,
    recentInfo,
    roleFocus,
    sources,
    queries,
    notes,
  };

  assertFactsAreVerbatim(result);
  return result;
}

/**
 * Internal invariant self-check: every fact must be a literal substring of the
 * snippet of the source it cites, and every index must resolve. This throws rather
 * than passing silently — a violated invariant means fabricated output.
 */
function assertFactsAreVerbatim(result: ResearchResult): void {
  for (const [bucket, facts] of [
    ['whatTheyDo', result.whatTheyDo],
    ['recentInfo', result.recentInfo],
    ['roleFocus', result.roleFocus],
  ] as const) {
    for (const fact of facts) {
      if (!Number.isInteger(fact.sourceIndex) || fact.sourceIndex < 0) {
        throw new Error(`research invariant violated: ${bucket} fact has a non-integer sourceIndex`);
      }
      const source = result.sources[fact.sourceIndex];
      if (!source) {
        throw new Error(
          `research invariant violated: ${bucket} fact cites source ${fact.sourceIndex}, which does not exist`,
        );
      }
      if (!source.snippet.includes(fact.text)) {
        throw new Error(
          `research invariant violated: ${bucket} fact is not a verbatim excerpt of source ${fact.sourceIndex}`,
        );
      }
    }
  }
}
