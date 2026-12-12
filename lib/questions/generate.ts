/**
 * Interview question generation (WAY-122).
 *
 * This produces a categorized list of likely interview questions from a resume and
 * a research result. It makes NO LLM call: PRD §Stack still lists LLM access as
 * undecided and there is no model SDK in `package.json`, so a question is built by
 * dropping text that already exists into a fixed template.
 *
 * Two sources of text, both verbatim:
 *
 *   1. The resume, via `extractResumeDetails` — every excerpt it returns is a
 *      literal substring of the resume text.
 *   2. `ResearchResult`, whose facts are themselves verbatim excerpts of the snippet
 *      of the source they cite (`lib/research/types.ts`).
 *
 * Every candidate question re-checks its own evidence before it is emitted, and
 * `assertGroundingIsVerbatim` re-checks the finished set. A candidate whose excerpt
 * is not literally present in the input it names is dropped, and a question with no
 * evidence to quote is emitted as a generic question with `grounding: []` rather
 * than padded with invented detail.
 *
 * The function is pure and synchronous: no network, no database, no clock, no
 * randomness, and no logging. Resume text is runtime input only and is never logged
 * or persisted (see `docs/resume-handling.md`).
 */

import type { ResearchFact, ResearchResult } from '@/lib/research/types';
import { extractResumeDetails } from './resume-details';
import type { GeneratedQuestion, QuestionCategory, QuestionGrounding, QuestionSet } from './types';

export type { GeneratedQuestion, QuestionCategory, QuestionGrounding, QuestionSet } from './types';

/** Never return fewer questions than this. */
export const MIN_QUESTIONS = 8;

/** Never return more questions than this. */
export const MAX_QUESTIONS = 12;

/** Every category must contribute at least this many questions. */
export const MIN_PER_CATEGORY = 2;

const CATEGORIES: readonly QuestionCategory[] = ['behavioral', 'technical', 'company_fit'];

/**
 * Behavioral prompts used when the resume yields nothing to quote. Ungrounded on
 * purpose: they ask about the candidate's own history without asserting anything
 * about it.
 */
const GENERIC_BEHAVIORAL: readonly string[] = [
  'Tell me about a time you disagreed with a teammate on a technical decision. How did you resolve it?',
  'Describe a project that slipped. What did you do, and what changed afterwards?',
  'Tell me about a time you had to learn something new quickly to get a project over the line.',
  'Walk me through the piece of work you are proudest of, and what made it hard.',
  'Tell me about a time you received hard feedback. What did you change?',
];

/** Technical prompts used when neither a skill nor a role focus can be quoted. */
const GENERIC_TECHNICAL: readonly string[] = [
  'Walk me through how you approach debugging a production issue in a system you did not write.',
  'How do you decide what to test, and where automated tests are worth the cost?',
  'Describe how you would review a change that touches data other teams depend on.',
  'How do you keep a codebase maintainable as it grows and more people touch it?',
];

/** Company-fit prompts used when no verified research fact can be quoted. */
const GENERIC_COMPANY_FIT: readonly string[] = [
  'Why are you looking to move right now, and what are you looking for in your next team?',
  'What kind of team and working style brings out your best work?',
  'What would you want to have accomplished in your first six months?',
];

/**
 * The behavioral fallback for a resume that is long on prose but short on bullets.
 * A bullet that failed the quantified-claim test ("Mentored two junior engineers")
 * still makes a fair STAR prompt.
 */
const EXPERIENCE_TEMPLATE = (excerpt: string): string =>
  `You wrote "${excerpt}" — talk me through what that involved, and what you took from it.`;

const ACHIEVEMENT_TEMPLATE = (excerpt: string): string =>
  `You wrote "${excerpt}" — walk me through the situation, what you did, and the result.`;

/**
 * Make a value safe to sit inside a template's double quotes.
 *
 * The grounding keeps the raw excerpt; only the sentence around it is sanitized. A
 * straight quote becomes an apostrophe so it cannot close the quotation early and
 * turn the rest of the sentence into a claim of ours.
 *
 * Exported because the talking-point step (WAY-123) quotes the same evidence inside
 * the same kind of sentence, and two spellings of "safe to sit inside quotes" would
 * eventually disagree.
 */
export function sanitizeForQuote(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/"/g, "'").trim();
}

/** A research fact, already checked against the snippet of the source it cites. */
type VerifiedFact = {
  text: string;
  sourceIndex: number;
  url: string;
};

function resumeGrounding(excerpt: string): QuestionGrounding {
  return { kind: 'resume', excerpt };
}

function researchGrounding(fact: VerifiedFact): QuestionGrounding {
  return { kind: 'research', excerpt: fact.text, sourceIndex: fact.sourceIndex, url: fact.url };
}

/**
 * Re-check one grounding against the input it names. This is the anti-fabrication
 * gate: a candidate whose excerpt is not literally present is discarded before it
 * can become a question.
 *
 * Exported so the talking-point step (WAY-123) re-checks its own evidence with the
 * identical rule rather than a parallel implementation that could drift.
 */
export function isGroundingVerbatim(
  grounding: QuestionGrounding,
  resumeText: string,
  research: ResearchResult,
): boolean {
  if (grounding.excerpt.length === 0) return false;
  if (grounding.kind === 'resume') return resumeText.includes(grounding.excerpt);
  const source = research.sources?.[grounding.sourceIndex];
  if (!source || typeof source.snippet !== 'string') return false;
  return source.snippet.includes(grounding.excerpt) && source.url === grounding.url;
}

/** Build a grounded question, or `null` if any of its excerpts cannot be verified. */
function groundedQuestion(
  category: QuestionCategory,
  text: string,
  groundings: QuestionGrounding[],
  resumeText: string,
  research: ResearchResult,
): GeneratedQuestion | null {
  if (groundings.length === 0) return null;
  if (!groundings.every((grounding) => isGroundingVerbatim(grounding, resumeText, research))) {
    return null;
  }
  return { category, text, grounding: groundings };
}

function genericQuestion(category: QuestionCategory, text: string): GeneratedQuestion {
  return { category, text, grounding: [] };
}

/**
 * Facts from one bucket, in order, kept only if they really are a verbatim excerpt
 * of the source they cite.
 *
 * `status !== 'ok'` yields nothing at all: a `no_info` or `ambiguous` result is not
 * allowed to seed a company detail, and its source list is empty by contract.
 */
function verifiedFacts(
  research: ResearchResult,
  bucket: readonly ResearchFact[] | undefined,
): VerifiedFact[] {
  if (research.status !== 'ok') return [];

  const out: VerifiedFact[] = [];
  for (const fact of Array.isArray(bucket) ? bucket : []) {
    if (!fact || typeof fact.text !== 'string' || fact.text.length === 0) continue;
    if (!Number.isInteger(fact.sourceIndex) || fact.sourceIndex < 0) continue;
    const source = research.sources?.[fact.sourceIndex];
    if (!source || typeof source.snippet !== 'string' || typeof source.url !== 'string') continue;
    if (!source.snippet.includes(fact.text)) continue;
    out.push({ text: fact.text, sourceIndex: fact.sourceIndex, url: source.url });
  }
  return out;
}

/**
 * Alternate two lists, starting with `primary`. Keeps a pool from being dominated by
 * one kind of evidence, so a candidate with six listed tools still gets asked about
 * what the role actually involves.
 */
function interleave<T>(primary: readonly T[], secondary: readonly T[]): T[] {
  const out: T[] = [];
  const length = Math.max(primary.length, secondary.length);
  for (let index = 0; index < length; index += 1) {
    if (index < primary.length) out.push(primary[index]);
    if (index < secondary.length) out.push(secondary[index]);
  }
  return out;
}

/**
 * The value a missing research result is read as: "no research ran".
 *
 * Chosen because it is the one reading that never licenses a company fact. It mirrors
 * the style of `lib/research/research.ts`, which type-checks its own inputs rather
 * than trusting them — this library is fed deserialized JSON at a server boundary,
 * where a missing field is a real possibility rather than a type error.
 */
const NO_RESEARCH: ResearchResult = {
  company: '',
  role: '',
  status: 'no_info',
  reason: 'provider_unavailable',
  whatTheyDo: [],
  recentInfo: [],
  roleFocus: [],
  sources: [],
  queries: [],
  notes: [],
};

/**
 * Generate a categorized question set from a resume and a research result.
 *
 * @param resumeText extracted resume text. Never logged; used only to quote.
 * @param research   the WAY-121 research result for the company + role.
 */
export function generateQuestions(resumeText: string, researchInput: ResearchResult): QuestionSet {
  const text = typeof resumeText === 'string' ? resumeText : '';
  const research = researchInput ?? NO_RESEARCH;
  const company = typeof research.company === 'string' ? research.company.trim() : '';
  const role = typeof research.role === 'string' ? research.role.trim() : '';
  const notes: string[] = [];

  const details = extractResumeDetails(text);
  const companyFacts = [
    ...verifiedFacts(research, research.whatTheyDo),
    ...verifiedFacts(research, research.recentInfo),
  ];
  const roleFacts = verifiedFacts(research, research.roleFocus);
  // Company-fit questions quote what the company is or has said. Only when there is
  // nothing at that level does a role-focus fact stand in for it.
  const fitFacts = companyFacts.length > 0 ? companyFacts : roleFacts;
  const allFacts = [...companyFacts, ...roleFacts];

  const rolePhrase = role.length > 0 ? `the ${role} role` : 'this role';
  const fitSubject = company.length > 0 ? company : 'The company';

  const pools: Record<QuestionCategory, GeneratedQuestion[]> = {
    behavioral: [],
    technical: [],
    company_fit: [],
  };

  // Text is globally unique: a question already queued anywhere is never queued
  // again, so the emitted set cannot contain duplicates.
  const claimed = new Set<string>();
  const add = (question: GeneratedQuestion | null): void => {
    if (!question) return;
    const key = question.text.replace(/\s+/g, ' ').trim().toLowerCase();
    if (key.length === 0 || claimed.has(key)) return;
    claimed.add(key);
    pools[question.category].push(question);
  };

  // ---------------------------------------------------------------- behavioral
  // Grounded candidates go in first and generic ones are appended by `fillTo`, so a
  // trim (which takes from the front of a pool) always drops a generic before a
  // grounded question.
  for (const excerpt of details.achievements) {
    add(
      groundedQuestion(
        'behavioral',
        ACHIEVEMENT_TEMPLATE(sanitizeForQuote(excerpt)),
        [resumeGrounding(excerpt)],
        text,
        research,
      ),
    );
  }
  for (const excerpt of details.experienceLines) {
    add(
      groundedQuestion(
        'behavioral',
        EXPERIENCE_TEMPLATE(sanitizeForQuote(excerpt)),
        [resumeGrounding(excerpt)],
        text,
        research,
      ),
    );
  }

  // ----------------------------------------------------------------- technical
  const skillQuestions = details.skills.map((skill) =>
    groundedQuestion(
      'technical',
      role.length > 0
        ? `How have you used ${skill} in practice, and how would you apply it as a ${role}?`
        : `How have you used ${skill} in practice, and where would it matter in this role?`,
      [resumeGrounding(skill)],
      text,
      research,
    ),
  );
  const roleFactQuestions = roleFacts.map((fact) =>
    groundedQuestion(
      'technical',
      `${fitSubject} describes ${rolePhrase} as "${sanitizeForQuote(fact.text)}" — how would you approach that?`,
      [researchGrounding(fact)],
      text,
      research,
    ),
  );
  for (const question of interleave(skillQuestions, roleFactQuestions)) add(question);

  // --------------------------------------------------------------- company fit
  // Every interview asks this one, and it needs no evidence, so it heads the pool
  // rather than being appended as a filler. It is the single deliberate exception to
  // "grounded first": it costs at most one company-fact question, which trimming
  // would have dropped anyway.
  const whyText =
    company.length > 0 && role.length > 0
      ? `Why ${company}, and why this ${role} role?`
      : company.length > 0
        ? `Why ${company}, and why this role?`
        : role.length > 0
          ? `Why this company, and why this ${role} role?`
          : 'Why this company, and why this role?';
  add(genericQuestion('company_fit', whyText));

  if (allFacts.length === 0) {
    // No verified research: never invent a company detail, and say so.
    notes.push(
      `No verified company research was available for ${company.length > 0 ? `"${company}"` : 'this company'}, so the company-fit questions are generic and quote nothing.`,
    );
  } else {
    for (const fact of fitFacts) {
      const quoted = sanitizeForQuote(fact.text);
      if (quoted.length === 0) continue;
      add(
        groundedQuestion(
          'company_fit',
          `${fitSubject} is described as "${quoted}" — why does that appeal to you?`,
          [researchGrounding(fact)],
          text,
          research,
        ),
      );
    }
  }

  // ------------------------------------------------------- pool sizing helpers
  const genericPools: Record<QuestionCategory, readonly string[]> = {
    behavioral: GENERIC_BEHAVIORAL,
    technical:
      role.length > 0
        ? [
            `Which parts of the ${role} role do you expect to be hardest for you, and why?`,
            ...GENERIC_TECHNICAL,
          ]
        : GENERIC_TECHNICAL,
    company_fit: GENERIC_COMPANY_FIT,
  };
  const genericCursor: Record<QuestionCategory, number> = {
    behavioral: 0,
    technical: 0,
    company_fit: 0,
  };

  /**
   * The next unused generic question for a category.
   *
   * The fixed lists are long enough that the numbered branch is unreachable today
   * (twelve generics exist and at most six are consumed before the floor of
   * `MIN_QUESTIONS` is met), but it guarantees the loops below terminate with unique
   * text if the lists are ever trimmed.
   */
  const nextGeneric = (category: QuestionCategory): GeneratedQuestion => {
    const pool = genericPools[category];
    const index = genericCursor[category];
    genericCursor[category] = index + 1;
    if (index < pool.length) return genericQuestion(category, pool[index]);
    return genericQuestion(
      category,
      `What else about your background should I be ready to discuss for this role? (${index - pool.length + 2})`,
    );
  };

  const poolSize = (): number =>
    CATEGORIES.reduce((count, category) => count + pools[category].length, 0);

  /** Bring one short category up to `MIN_PER_CATEGORY` with generic questions. */
  const fillTo = (category: QuestionCategory, floor: number): void => {
    while (pools[category].length < floor) add(nextGeneric(category));
  };

  for (const category of CATEGORIES) fillTo(category, MIN_PER_CATEGORY);

  // If the evidence was thin enough that the pools cannot reach the floor overall,
  // keep adding generic questions, smallest pool first, so the set stays balanced.
  while (poolSize() < MIN_QUESTIONS) {
    const smallest = [...CATEGORIES].sort(
      (a, b) => pools[a].length - pools[b].length || CATEGORIES.indexOf(a) - CATEGORIES.indexOf(b),
    )[0];
    add(nextGeneric(smallest));
  }

  // ------------------------------------------------------------- selection
  // Grounded first within each pool, so a question dropped at the cap is a generic
  // one; stable, so every other relative order is preserved.
  for (const category of CATEGORIES) {
    pools[category] = [
      ...pools[category].filter((question) => question.grounding.length > 0),
      ...pools[category].filter((question) => question.grounding.length === 0),
    ];
  }

  // Round-robin across categories, so no category dominates the set.
  const selected: GeneratedQuestion[] = [];
  const cursor: Record<QuestionCategory, number> = { behavioral: 0, technical: 0, company_fit: 0 };
  let progressed = true;
  while (selected.length < MAX_QUESTIONS && progressed) {
    progressed = false;
    for (const category of CATEGORIES) {
      if (selected.length >= MAX_QUESTIONS) break;
      const pool = pools[category];
      if (cursor[category] >= pool.length) continue;
      selected.push(pool[cursor[category]]);
      cursor[category] += 1;
      progressed = true;
    }
  }

  // --------------------------------------------------------------------- notes
  const dropped = poolSize() - selected.length;
  if (dropped > 0) {
    notes.push(
      `${dropped} candidate question(s) were left out to keep the set at ${MAX_QUESTIONS}; grounded questions were preferred over generic ones.`,
    );
  }
  for (const category of CATEGORIES) {
    const groundedInSet = selected.some(
      (question) => question.category === category && question.grounding.length > 0,
    );
    const present = selected.some((question) => question.category === category);
    if (!present || groundedInSet === false) {
      notes.push(
        `The ${category.replace('_', '-')} questions are generic: neither the resume nor the research supplied quotable evidence for that section.`,
      );
    }
  }
  if (allFacts.length > 0) {
    const urls = new Set(allFacts.map((fact) => fact.url));
    notes.push(
      `Quoted ${allFacts.length} verbatim research excerpt(s) from ${urls.size} source(s); each is a literal substring of the snippet it cites.`,
    );
  }
  notes.push(
    'Questions are assembled from fixed templates and text taken word-for-word from the resume and the research result. No LLM was used and nothing was rephrased.',
  );

  const result: QuestionSet = { company, role, questions: selected, notes };
  assertGroundingIsVerbatim(result, text, research);
  return result;
}

/**
 * Internal invariant self-check, mirroring `assertFactsAreVerbatim` in the research
 * step: no question may be empty, no question may repeat, and every grounding must
 * be a literal substring of the input it names. This throws rather than passing
 * silently — a violated invariant means a question is quoting something its source
 * never said.
 */
function assertGroundingIsVerbatim(
  result: QuestionSet,
  resumeText: string,
  research: ResearchResult,
): void {
  const seen = new Set<string>();
  for (const question of result.questions) {
    const key = question.text.replace(/\s+/g, ' ').trim().toLowerCase();
    if (key.length === 0) {
      throw new Error('question invariant violated: emitted an empty question');
    }
    if (seen.has(key)) {
      throw new Error('question invariant violated: emitted a duplicate question');
    }
    seen.add(key);
    for (const grounding of question.grounding) {
      if (!isGroundingVerbatim(grounding, resumeText, research)) {
        throw new Error(
          `question invariant violated: a ${grounding.kind} grounding is not a verbatim substring of its source`,
        );
      }
    }
  }
}
