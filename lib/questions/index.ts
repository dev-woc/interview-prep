/**
 * Barrel for the interview question and talking-point steps (WAY-122/123).
 *
 * Both steps are extractive and template-based: there is no LLM call, and no
 * `lib/questions/**` module may touch the network, a database, or `console`. Since
 * resume text flows through this step, that last one is a privacy rule, not a style
 * preference — see `docs/resume-handling.md` and `lib/resume/safe-log.ts`, the one
 * sanctioned logger in this repo.
 *
 * `app/actions.ts` imports both steps through `lib/prep-pipeline.ts`, which joins
 * them with the research step and returns the stored v2 prep doc (WAY-124). The
 * pipeline passes their output through unchanged, so the verbatim invariants
 * asserted here hold all the way to `components/PrepDocView.tsx`.
 */

export {
  generateQuestions,
  isGroundingVerbatim,
  MAX_QUESTIONS,
  MIN_PER_CATEGORY,
  MIN_QUESTIONS,
  sanitizeForQuote,
} from './generate';
export {
  extractResumeDetails,
  findContextHeading,
  findMetric,
  leadingClause,
  linesMentioning,
  outcomeClause,
  siblingBullets,
  TECH_TERMS,
} from './resume-details';
export type { ResumeDetails } from './resume-details';
export { generateTalkingPoints, MAX_POINTS, MIN_POINTS, STAR_ORDER } from './talking-points';
export type {
  GeneratedQuestion,
  QuestionCategory,
  QuestionGrounding,
  QuestionSet,
  StarLabel,
  TalkingPoint,
  TalkingPointSet,
  TalkingPointsResult,
} from './types';
