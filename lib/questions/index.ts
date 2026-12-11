/**
 * Barrel for the interview question generation step (WAY-122).
 *
 * The step is extractive and template-based: there is no LLM call, and no
 * `lib/questions/**` module may touch the network, a database, or `console`. Since
 * resume text flows through this step, that last one is a privacy rule, not a style
 * preference — see `docs/resume-handling.md` and `lib/resume/safe-log.ts`, the one
 * sanctioned logger in this repo.
 *
 * Nothing in `app/` imports this yet: wiring it into `app/actions.ts` is owned by
 * WAY-123/124.
 */

export { generateQuestions, MAX_QUESTIONS, MIN_PER_CATEGORY, MIN_QUESTIONS } from './generate';
export { extractResumeDetails, TECH_TERMS } from './resume-details';
export type { ResumeDetails } from './resume-details';
export type {
  GeneratedQuestion,
  QuestionCategory,
  QuestionGrounding,
  QuestionSet,
} from './types';
