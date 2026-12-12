/**
 * The prep-doc generation pipeline (WAY-124).
 *
 * This is the one place the three existing steps are joined up:
 *
 *   1. `researchCompanyRole` — sourced facts about the company + role (WAY-121)
 *   2. `generateQuestions`   — categorized questions grounded in the resume and
 *                              the research (WAY-122)
 *   3. `generateTalkingPoints` — per-question talking points, STAR-shaped for
 *                              behavioral questions (WAY-123)
 *
 * ## What this module deliberately does NOT do
 *
 * It does not rewrite, summarize, reorder, dedupe, truncate or extend anything the
 * steps return. Each output is dropped into the v2 document exactly as it came
 * back. That is the no-fabrication rule made structural: this module has no way to
 * introduce a company fact, a question, or a talking point that the steps did not
 * produce, so it cannot invent one. It also means the verbatim invariants each step
 * asserts internally (`source.snippet.includes(fact.text)`, every
 * `QuestionGrounding.excerpt` a literal substring of the input it names) survive
 * the trip to storage untouched.
 *
 * A `no_info` or `ambiguous` research result is a *successful* run of this pipeline.
 * The result carries its own `notes` explaining what could not be verified, and the
 * renderer shows them. Replacing that with a cheerful summary would be exactly the
 * fabrication the research step is built to avoid.
 *
 * ## Privacy
 *
 * Resume text flows through here. Nothing is logged — this module makes no
 * `console` call at all, and must not start: the only sanctioned logger in this
 * repo is `lib/resume/safe-log.ts`, and its signature cannot carry text. The
 * resume is runtime input, never persisted, and the stored v2 document contains
 * only the verbatim excerpts a question or talking point already quotes as its
 * grounding. See `docs/resume-handling.md`.
 */

import { generateQuestions, generateTalkingPoints } from '@/lib/questions';
import { researchCompanyRole } from '@/lib/research/research';
import type { SearchProvider } from '@/lib/research/search-provider';
import type { PrepDocContentV2 } from '@/lib/prep-doc-content';

/** The request-time inputs one prep doc is generated from. */
export type PrepDocPipelineInput = {
  /** Extracted resume text. Runtime input only; never logged, never persisted. */
  resumeText: string;
  role: string;
  company: string;
};

/**
 * Run the full pipeline and return the v2 document to store.
 *
 * @param input    the resume, role and company from the request
 * @param provider the search backend, resolved at request time by the caller so
 *                 this module has no module-level singleton. `null`/`undefined`
 *                 is a supported input and yields an honest `no_info` research
 *                 result with `reason: 'provider_unavailable'`.
 * @param now      the generation clock, injected so tests are deterministic.
 */
export async function buildPrepDocContent(
  input: PrepDocPipelineInput,
  provider: SearchProvider | null | undefined,
  now: Date = new Date(),
): Promise<PrepDocContentV2> {
  const { resumeText, role, company } = input;

  const research = await researchCompanyRole({ company, role }, provider);
  const questions = generateQuestions(resumeText, research);
  const talkingPoints = generateTalkingPoints(resumeText, questions);

  return {
    version: 2,
    role,
    company,
    generatedAt: now.toISOString(),
    // Passed through unchanged. Do not map, filter or summarize these.
    research,
    questions,
    talkingPoints,
  };
}
