/**
 * The stored shape of a generated prep doc (WAY-124).
 *
 * A prep doc is persisted as one JSONB column (`prep_docs.content`), so the shape
 * below is the interface between the generator (`lib/prep-pipeline.ts`, server
 * side) and the renderer (`components/PrepDocView.tsx`). It is versioned because
 * documents written by an earlier version stay readable forever — a share link is
 * a permanent, unauthenticated URL.
 *
 * ## v1 — the scaffold shape
 *
 * Free-text fields (`companyResearch`, `resumeExcerpt`, `questions: string[]`,
 * `talkingPoints: string[]`) holding placeholder content. Nothing writes v1 any
 * more; it is accepted on read so links minted before WAY-124 keep working.
 *
 * ## v2 — the generated shape
 *
 * Structured, sourced output passed through from the pipeline unchanged:
 *
 *   - `research`      — a `ResearchResult`. Every fact is a verbatim excerpt of
 *                       the snippet of the source it cites, and every source has a
 *                       real URL. `status: 'no_info'`/`'ambiguous'` carry a
 *                       `reason` and human-readable `notes` instead of facts.
 *   - `questions`     — a `QuestionSet`. Each question carries the evidence
 *                       (`grounding`) it quotes, which is a literal substring of
 *                       the resume or of a cited research snippet.
 *   - `talkingPoints` — a `TalkingPointsResult`, one `set` per question, keyed by
 *                       `questionIndex`.
 *
 * Anti-fabrication rule for this module: it stores and validates, it never
 * generates. Nothing here invents a field, a question, or a company fact, and no
 * v2 field may be rewritten between the pipeline and the renderer.
 *
 * Privacy rule: v2 stores NO raw resume text. The only resume-derived strings in a
 * stored document are the verbatim excerpts a question or a talking point already
 * quotes as its grounding — which is exactly what the reader is shown, and why.
 * See `docs/resume-handling.md`.
 */

import type { QuestionSet, TalkingPointsResult } from '@/lib/questions/types';
import type { ResearchResult } from '@/lib/research/types';

/** Legacy prep doc: free-text placeholder content (pre-WAY-124). Read-only. */
export type PrepDocContentV1 = {
  version: 1;
  role: string;
  company: string;
  resumeExcerpt: string;
  companyResearch: string;
  questions: string[];
  talkingPoints: string[];
};

/** A fully generated prep doc. See the module comment for the field contract. */
export type PrepDocContentV2 = {
  version: 2;
  role: string;
  company: string;
  /** ISO-8601 timestamp of generation, from the pipeline's injected clock. */
  generatedAt: string;
  /** Passed through from `researchCompanyRole` unchanged. */
  research: ResearchResult;
  /** Passed through from `generateQuestions` unchanged. */
  questions: QuestionSet;
  /** Passed through from `generateTalkingPoints` unchanged. */
  talkingPoints: TalkingPointsResult;
};

/** Any stored prep doc, in any version a share link might still point at. */
export type PrepDocContent = PrepDocContentV1 | PrepDocContentV2;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * The original v1 check, unchanged: `version === 1` plus the four field types.
 */
export function isPrepDocContentV1(value: unknown): value is PrepDocContentV1 {
  if (!isRecord(value)) return false;
  return (
    value.version === 1 &&
    typeof value.role === 'string' &&
    typeof value.company === 'string' &&
    typeof value.resumeExcerpt === 'string' &&
    Array.isArray(value.questions) &&
    Array.isArray(value.talkingPoints)
  );
}

/**
 * Shape gate for v2.
 *
 * This is deliberately a *shape* check, not a full validator: it proves the doc is
 * a v2 document and that the three structures the renderer iterates over exist and
 * are arrays. Deep validation of the research/question/talking-point internals
 * belongs to the steps that produced them (`lib/research/research.ts` asserts its
 * own verbatim invariant, and the generators assert theirs), so re-implementing it
 * here would only be a second, weaker copy. What matters at this boundary is that a
 * malformed row is rejected rather than handed to the renderer to crash on.
 */
export function isPrepDocContentV2(value: unknown): value is PrepDocContentV2 {
  if (!isRecord(value)) return false;
  if (value.version !== 2) return false;
  if (typeof value.role !== 'string') return false;
  if (typeof value.company !== 'string') return false;
  if (typeof value.generatedAt !== 'string') return false;

  const research = value.research;
  if (!isRecord(research)) return false;
  if (typeof research.status !== 'string') return false;
  if (!Array.isArray(research.sources)) return false;
  if (!Array.isArray(research.notes)) return false;

  const questions = value.questions;
  if (!isRecord(questions)) return false;
  if (!Array.isArray(questions.questions)) return false;

  const talkingPoints = value.talkingPoints;
  if (!isRecord(talkingPoints)) return false;
  if (!Array.isArray(talkingPoints.sets)) return false;

  return true;
}

/**
 * Accepts any prep doc version this app has ever written.
 *
 * Used on read (`getPrepDocByToken`): a row that fails this is treated as absent,
 * so a corrupt or unrecognised document produces the not-found page rather than a
 * partially rendered one.
 */
export function isPrepDocContent(value: unknown): value is PrepDocContent {
  return isPrepDocContentV1(value) || isPrepDocContentV2(value);
}
