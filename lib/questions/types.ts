/**
 * Types for interview question generation (WAY-122).
 *
 * Design rule: this step is EXTRACTIVE and TEMPLATE-BASED, exactly like the
 * research step in `lib/research/**`. There is no LLM call and no model SDK in
 * this repo, and PRD §Stack still lists LLM access as undecided, so a question is
 * assembled from a fixed template plus text taken word-for-word from one of two
 * inputs:
 *
 *   - the resume text, or
 *   - a `ResearchFact`, which is itself a verbatim excerpt of the snippet of the
 *     source it cites (`lib/research/types.ts`).
 *
 * Every `QuestionGrounding.excerpt` is therefore a literal substring of the input
 * it came from — enforced at runtime by `generateQuestions`. Nothing here is
 * paraphrased, summarized, or completed from model knowledge.
 *
 * Resume content is runtime input only and is never logged; see
 * `docs/resume-handling.md` and `lib/resume/safe-log.ts`.
 */

/** The three buckets a generated question can fall into. */
export type QuestionCategory = 'behavioral' | 'technical' | 'company_fit';

/**
 * Why a question is being asked — the evidence it quotes, if any.
 *
 * A generic question (one that quotes nothing) carries `grounding: []`. A question
 * is never given a grounding it cannot back up: the generator drops any candidate
 * whose excerpt it cannot verify as a substring of the named input.
 */
export type QuestionGrounding =
  /** A verbatim substring of the resume text. */
  | { kind: 'resume'; excerpt: string }
  /** A verbatim excerpt of `sources[sourceIndex].snippet`. */
  | { kind: 'research'; excerpt: string; sourceIndex: number; url: string };

/** One generated interview question, with the evidence it is built from. */
export type GeneratedQuestion = {
  category: QuestionCategory;
  /** The question text shown to the candidate. */
  text: string;
  /** Evidence quoted by `text`. Empty for generic questions; never fabricated. */
  grounding: QuestionGrounding[];
};

/** The full output of one generation run. */
export type QuestionSet = {
  /** Echoed from the research input, never inferred from the resume. */
  company: string;
  /** Echoed from the research input, never inferred from the resume. */
  role: string;
  questions: GeneratedQuestion[];
  /** Human-readable explanation of what was generated and what was missing. */
  notes: string[];
};
