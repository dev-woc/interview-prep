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

// ---------------------------------------------------------------------------
// Talking points (WAY-123)
// ---------------------------------------------------------------------------

/**
 * The four STAR beats a behavioral talking point is built from.
 *
 * A point labelled `null` is not part of a STAR arc at all — technical and
 * company-fit talking points are plain bullets, and forcing them into STAR would
 * be a claim about the shape of the candidate's story rather than a prompt.
 */
export type StarLabel = 'situation' | 'task' | 'action' | 'result';

/**
 * One thing the candidate could say, with the evidence it is drawn from.
 *
 * The same anti-fabrication rule as `GeneratedQuestion` applies: `text` is a fixed
 * template, and every excerpt in `grounding` is a literal substring of the input it
 * names. A prompt with no evidence (`grounding: []`) asks the candidate to supply
 * the detail rather than asserting one.
 */
export type TalkingPoint = {
  /** Which STAR beat this is, or `null` for a plain bullet. */
  label: StarLabel | null;
  /** The prompt shown to the candidate. */
  text: string;
  /** Evidence quoted by `text`. Empty when the resume supplied nothing. */
  grounding: QuestionGrounding[];
};

/** The talking points for one generated question, in question order. */
export type TalkingPointSet = {
  /** Index into the `QuestionSet.questions` this set belongs to. */
  questionIndex: number;
  /** Echoed from that question, never re-derived. */
  category: QuestionCategory;
  /** `star` for behavioral questions, `bullets` for the rest. */
  format: 'star' | 'bullets';
  points: TalkingPoint[];
};

/** The full output of one talking-points run. */
export type TalkingPointsResult = {
  sets: TalkingPointSet[];
  /** Human-readable explanation of what was quoted and what was missing. */
  notes: string[];
};
