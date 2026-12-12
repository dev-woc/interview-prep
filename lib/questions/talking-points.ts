/**
 * Talking-point generation (WAY-123).
 *
 * For every question the WAY-122 generator produced, this builds the handful of
 * things the candidate could actually say. It makes NO LLM call, for the same reason
 * the question step makes none: PRD §Stack still lists LLM access as undecided and
 * there is no model SDK in `package.json`.
 *
 * A talking point is therefore a fixed template with text dropped into it, and the
 * text comes from exactly two places:
 *
 *   1. The resume, via `extractResumeDetails`, `findContextHeading`, `findMetric`,
 *      `outcomeClause`, `leadingClause`, `siblingBullets` and `linesMentioning` —
 *      every one of which returns a literal substring of the resume text.
 *   2. A research grounding the question *already* quotes. No research excerpt is
 *      introduced at this step; a fact is only ever repeated from the question that
 *      carries it, and `assertTalkingPointsVerbatim` re-checks that it is the same
 *      fact and not a new one.
 *
 * Where there is no evidence, the point is emitted as an honest ungrounded prompt
 * ("the resume records no metric for this — state the outcome you can verify")
 * rather than padded with invented detail. A STAR arc is never completed with a made
 * up situation, task, action or result.
 *
 * A set does not repeat itself either: no resume excerpt is quoted by two beats of one
 * STAR arc, nor by two points of one set. A Result that restated the Action would
 * leave the arc with nothing to say about the outcome, and the same claim told twice
 * reads as a second story when it is the same one.
 *
 * The function is pure and synchronous: no network, no database, no clock, no
 * randomness, and no logging. Resume text is runtime input only and is never logged
 * or persisted (see `docs/resume-handling.md`).
 */

import type { ResearchResult } from '@/lib/research/types';
import { isGroundingVerbatim, sanitizeForQuote } from './generate';
import {
  extractResumeDetails,
  findContextHeading,
  findMetric,
  leadingClause,
  linesMentioning,
  outcomeClause,
  siblingBullets,
} from './resume-details';
import type { ResumeDetails } from './resume-details';
import type {
  GeneratedQuestion,
  QuestionGrounding,
  QuestionSet,
  StarLabel,
  TalkingPoint,
  TalkingPointSet,
  TalkingPointsResult,
} from './types';

/** Every non-behavioral set has at least this many points. */
export const MIN_POINTS = 2;

/** No set has more than this many points. */
export const MAX_POINTS = 4;

/** The STAR arc, in the order a behavioral set must present it. */
export const STAR_ORDER: readonly StarLabel[] = ['situation', 'task', 'action', 'result'];

/**
 * What counts as a claim rather than a name, for the no-repeat rule below. A skill
 * token ("Kubernetes", "React") is a name the resume lists and may be mentioned in
 * any number of answers; anything longer is a claim, and telling one twice is not a
 * second story.
 */
const MIN_CLAIM_CHARS = 24;
const MIN_CLAIM_WORDS = 4;

const STAR_PREFIX: Record<StarLabel, string> = {
  situation: 'Situation:',
  task: 'Task:',
  action: 'Action:',
  result: 'Result:',
};

/**
 * Prompts used to reach `MIN_POINTS` when the resume supplied nothing to quote.
 * Ungrounded on purpose: they ask the candidate for the detail rather than asserting
 * it, which is the same bargain `GENERIC_TECHNICAL` makes in the question step.
 */
const FALLBACK_TECHNICAL: readonly string[] = [
  'Talk through a system you built and a decision you would make differently now.',
  'Name a bug that taught you something about how the system really works.',
  'Describe how you would get up to speed on a codebase you have never seen.',
];

const FALLBACK_COMPANY_FIT: readonly string[] = [
  'Say why this team and this problem are the ones you want next.',
  'Name the part of the work that would keep you interested past the first month.',
  'Have a question ready about how the team decides what to build.',
];

function resumeGrounding(excerpt: string): QuestionGrounding {
  return { kind: 'resume', excerpt };
}

/** A counter over an evidence pool, shared across every set so nothing repeats. */
type Pool = {
  values: readonly string[];
  cursor: number;
};

/** Take the next value this pool has not handed out yet, or `null` when drained. */
function takeUnused(pool: Pool, used: Set<string>): string | null {
  while (pool.cursor < pool.values.length) {
    const value = pool.values[pool.cursor];
    pool.cursor += 1;
    if (used.has(value)) continue;
    used.add(value);
    return value;
  }
  return null;
}

/**
 * The next skill to mention, reusing an already-used one once the pool is drained.
 *
 * Skills are the one pool that may repeat. Naming the same tool in two answers is not
 * a fabrication — "mention your TypeScript experience" stays true however often it is
 * said — so an exhausted skill pool falls back to the first skill rather than
 * offering nothing. Achievements deliberately do NOT go through here: one story told
 * twice as a "second story" is a worse answer than admitting there is no second one.
 */
function nextSkill(pool: Pool, used: Set<string>): string | null {
  const unused = takeUnused(pool, used);
  if (unused !== null) return unused;
  return pool.values.length > 0 ? pool.values[0] : null;
}

/** Pad a set up to `MIN_POINTS` with ungrounded prompts the candidate fills in. */
function padToMinimum(points: TalkingPoint[], fallbacks: readonly string[]): TalkingPoint[] {
  let index = 0;
  while (points.length < MIN_POINTS && index < fallbacks.length) {
    points.push({ label: null, text: fallbacks[index], grounding: [] });
    index += 1;
  }
  return points;
}

/** One quote-bearing bullet: `lead` frames it, the excerpt is the evidence. */
function quotedBullet(lead: string, excerpt: string): TalkingPoint {
  return {
    label: null,
    text: `${lead} "${sanitizeForQuote(excerpt)}"`,
    grounding: [resumeGrounding(excerpt)],
  };
}

/** A STAR beat that quotes one resume excerpt. */
function starPoint(label: StarLabel, body: string, groundings: QuestionGrounding[]): TalkingPoint {
  return { label, text: `${STAR_PREFIX[label]} ${body}`, grounding: groundings };
}

/** The resume excerpt a question is already grounded in, if any. */
function anchorExcerpt(question: QuestionSet['questions'][number] | undefined): string | null {
  const groundings = Array.isArray(question?.grounding) ? question.grounding : [];
  const resume = groundings.find((grounding) => grounding.kind === 'resume');
  return resume && resume.excerpt.length > 0 ? resume.excerpt : null;
}

/** The research groundings a question already quotes. Never new text. */
function researchGroundings(question: QuestionSet['questions'][number] | undefined): QuestionGrounding[] {
  const groundings = Array.isArray(question?.grounding) ? question.grounding : [];
  return groundings.filter(
    (grounding) => grounding.kind === 'research' && grounding.excerpt.length > 0,
  );
}

/**
 * The four-beat STAR arc for a behavioral question.
 *
 * Situation quotes the employer heading above the bullet. Action quotes the bullet,
 * because that is the whole of what the candidate did. Task quotes the part of the
 * bullet that says what was asked for — its opening clause, with the outcome clause
 * held back for the Result beat; where the bullet opens with its own outcome and has
 * no such clause, Task falls back to a sibling bullet from the same block, and
 * failing that says the resume records no task. Result quotes the outcome clause
 * (`cutting failed runs by 60%`) and the metric within it.
 *
 * The effect is that the three beats describing the work never quote the same run of
 * text twice. A beat with no evidence is emitted ungrounded and says so — the arc is
 * always four points, but it is never completed from model knowledge.
 */
function buildStarSet(
  questionIndex: number,
  question: GeneratedQuestion | undefined,
  resumeText: string,
  pools: { achievements: Pool; experience: Pool },
  used: Set<string>,
  quoteResume: boolean,
): TalkingPointSet {
  const anchor = quoteResume
    ? anchorExcerpt(question) ??
      takeUnused(pools.achievements, used) ??
      takeUnused(pools.experience, used)
    : null;

  const points: TalkingPoint[] = [];

  // Situation — where the candidate was when this happened.
  const heading = anchor === null ? null : findContextHeading(resumeText, anchor);
  points.push(
    heading === null
      ? starPoint('situation', 'the resume records no employer for this — describe where you were and what was at stake.', [])
      : starPoint('situation', `you were at "${sanitizeForQuote(heading)}" — set the scene, and name what was at stake.`, [
          resumeGrounding(heading),
        ]),
  );

  if (anchor === null) {
    points.push(starPoint('task', 'the resume records no task for this — state what you were asked to own.', []));
    points.push(starPoint('action', 'the resume records no detail for this — list the steps you took.', []));
    points.push(starPoint('result', 'the resume records no metric for this — state the outcome you can verify.', []));
    return { questionIndex, category: 'behavioral', format: 'star', points };
  }

  // ---------------------------------------------------------------- Task
  // The bullet's own opening is the task it was asked for. It is quoted only when
  // the outcome clause sits after it, so the Result beat below has a distinct run of
  // text left to quote.
  const lead = leadingClause(anchor);
  if (lead !== null) {
    points.push(starPoint('task', `what you were asked to own — "${sanitizeForQuote(lead)}"`, [resumeGrounding(lead)]));
  } else {
    // No opening to quote, so the nearest thing the candidate actually wrote is the
    // next claim in the same block of bullets. It is never the anchor itself.
    const sibling = siblingBullets(resumeText, anchor).find(
      (excerpt) => !used.has(excerpt) && excerpt !== anchor,
    );
    if (sibling !== undefined) {
      used.add(sibling);
      points.push(
        starPoint(
          'task',
          `the same role also records "${sanitizeForQuote(sibling)}" — say what you were asked to own.`,
          [resumeGrounding(sibling)],
        ),
      );
    } else {
      points.push(
        starPoint('task', 'the resume records no task for this — state what you were asked to own.', []),
      );
    }
  }

  // -------------------------------------------------------------- Action
  points.push(starPoint('action', `the steps you took — "${sanitizeForQuote(anchor)}"`, [resumeGrounding(anchor)]));

  // -------------------------------------------------------------- Result
  const outcome = outcomeClause(anchor);
  const metric = findMetric(anchor);
  if (metric === null) {
    // No number in the bullet, so no claim about the outcome is supportable.
    points.push(starPoint('result', 'the resume records no metric for this — state the outcome you can verify.', []));
  } else if (outcome === null || outcome === anchor) {
    // The number is the last thing the bullet says ("Cut infrastructure costs by
    // 20%"), so its outcome clause is the whole bullet — which the Action beat is
    // already quoting. The metric is the one piece of evidence left that the arc has
    // not used, and quoting it twice would tell the candidate's story once.
    points.push(
      starPoint(
        'result',
        `the resume records ${sanitizeForQuote(metric)} — name what that changed, and how it was measured.`,
        [resumeGrounding(metric)],
      ),
    );
  } else {
    points.push(
      starPoint(
        'result',
        `the resume records ${sanitizeForQuote(metric)} — "${sanitizeForQuote(outcome)}"`,
        [resumeGrounding(outcome), resumeGrounding(metric)],
      ),
    );
  }

  return { questionIndex, category: 'behavioral', format: 'star', points };
}

/**
 * bullets for a technical question.
 *
 * A question grounded in a named skill leads with that skill and quotes the bullets
 * that mention it. A question grounded in the role description repeats that research
 * fact and connects it to a skill or an achievement. Either way at least one point
 * quotes the resume.
 */
function buildTechnicalSet(
  questionIndex: number,
  question: GeneratedQuestion | undefined,
  resumeText: string,
  details: ResumeDetails,
  pools: { achievements: Pool; skills: Pool },
  used: Set<string>,
  quoteResume: boolean,
): TalkingPointSet {
  const points: TalkingPoint[] = [];

  const anchor = anchorExcerpt(question);
  const askedSkill =
    quoteResume && anchor !== null && details.skills.includes(anchor) ? anchor : null;

  if (askedSkill !== null) {
    // The skill itself is a slice of the resume, so quoting it invents nothing.
    points.push({
      label: null,
      text: `Talk about your ${sanitizeForQuote(askedSkill)} work — how you have used it, and where it mattered.`,
      grounding: [resumeGrounding(askedSkill)],
    });

    for (const excerpt of linesMentioning(resumeText, askedSkill)
      .filter((line) => !used.has(line))
      .slice(0, 2)) {
      used.add(excerpt);
      points.push(quotedBullet(`Bring up your ${sanitizeForQuote(askedSkill)} work —`, excerpt));
    }
  }

  // A resume with nothing in it gets nothing quoted from anywhere. Repeating a
  // research fact here would dress up an empty answer as a prepared one.
  if (quoteResume) {
    for (const grounding of researchGroundings(question)) {
      if (grounding.kind !== 'research') continue;
      points.push({
        label: null,
        text: `They describe the role as "${sanitizeForQuote(grounding.excerpt)}" — connect that to what you have already done.`,
        grounding: [grounding],
      });
      break;
    }
  }

  if (quoteResume) {
    const achievement = takeUnused(pools.achievements, used);
    if (achievement !== null) {
      points.push(quotedBullet('Have a quantified story ready —', achievement));
    }
  }

  if (askedSkill === null && quoteResume) {
    const skill = nextSkill(pools.skills, used);
    if (skill !== null) {
      points.push({
        label: null,
        text: `Mention your ${sanitizeForQuote(skill)} experience and where it would help here.`,
        grounding: [resumeGrounding(skill)],
      });
    }
  }

  return {
    questionIndex,
    category: 'technical',
    format: 'bullets',
    points: padToMinimum(points, FALLBACK_TECHNICAL).slice(0, MAX_POINTS),
  };
}

/**
 * bullets for a company-fit question.
 *
 * Top of the list is the research fact the question already quotes, when it has one;
 * the rest is resume evidence that backs up the interest. No new research text is
 * allowed in, so a `no_info` run can only ever quote the resume.
 */
function buildCompanyFitSet(
  questionIndex: number,
  question: GeneratedQuestion | undefined,
  details: ResumeDetails,
  pools: { achievements: Pool; skills: Pool },
  used: Set<string>,
  quoteResume: boolean,
): TalkingPointSet {
  const points: TalkingPoint[] = [];

  if (quoteResume) {
    for (const grounding of researchGroundings(question)) {
      if (grounding.kind !== 'research') continue;
      points.push({
        label: null,
        text: `They are described as "${sanitizeForQuote(grounding.excerpt)}" — say what that connects to in your own work.`,
        grounding: [grounding],
      });
      break;
    }
  }

  if (quoteResume) {
    const first = takeUnused(pools.achievements, used);
    if (first !== null) points.push(quotedBullet('Point to this as evidence you can do the job —', first));

    const skill = nextSkill(pools.skills, used);
    if (skill !== null) {
      points.push({
        label: null,
        text: `Mention your ${sanitizeForQuote(skill)} experience and where it would help here.`,
        grounding: [resumeGrounding(skill)],
      });
    }

    const second = takeUnused(pools.achievements, used);
    if (second !== null) points.push(quotedBullet('Have a second story ready —', second));
  }

  return {
    questionIndex,
    category: 'company_fit',
    format: 'bullets',
    points: padToMinimum(points, FALLBACK_COMPANY_FIT).slice(0, MAX_POINTS),
  };
}

/** The value a missing question set is read as: nothing to build points for. */
const NO_QUESTIONS: QuestionSet = { company: '', role: '', questions: [], notes: [] };

/**
 * Build STAR-shaped talking points for every question in a set.
 *
 * @param resumeText  extracted resume text. Never logged; used only to quote.
 * @param questionSet the WAY-122 output. Research text is only ever repeated from a
 *                    question's own grounding, never introduced here.
 */
export function generateTalkingPoints(
  resumeText: string,
  questionSet: QuestionSet,
): TalkingPointsResult {
  const text = typeof resumeText === 'string' ? resumeText : '';
  const set = questionSet ?? NO_QUESTIONS;
  const questions = Array.isArray(set.questions) ? set.questions : [];
  const details = extractResumeDetails(text);

  // Whether the resume had anything quotable in it at all. When it did not, every
  // point in every set is emitted ungrounded — including research text, which is
  // otherwise fair game to repeat. Dressing an empty answer in a company fact would
  // make a talking point look prepared when the candidate has nothing behind it.
  const quoteResume =
    details.achievements.length > 0 ||
    details.skills.length > 0 ||
    details.experienceLines.length > 0;

  const quantified = details.achievements.filter((excerpt) => findMetric(excerpt) !== null);
  const pools = {
    achievements: { values: quantified.length > 0 ? quantified : details.achievements, cursor: 0 },
    skills: { values: details.skills, cursor: 0 },
  };
  const starPools = {
    achievements: { values: details.achievements, cursor: 0 },
    experience: { values: details.experienceLines, cursor: 0 },
  };
  // Shared across every set so the pools below hand out distinct excerpts. A STAR
  // set whose question already quotes its own bullet uses that bullet directly and
  // does not draw from a pool, so an excerpt can in principle appear in both places
  // — that is the question and the talking point pointing at the same line of the
  // resume, which is correct rather than a duplicate.
  const used = new Set<string>();

  const sets: TalkingPointSet[] = questions.map((question, questionIndex) =>
    question?.category === 'behavioral'
      ? buildStarSet(questionIndex, question, text, starPools, used, quoteResume)
      : question?.category === 'technical'
        ? buildTechnicalSet(questionIndex, question, text, details, pools, used, quoteResume)
        : buildCompanyFitSet(questionIndex, question, details, pools, used, quoteResume),
  );

  // --------------------------------------------------------------- notes
  const notes: string[] = [];

  if (!quoteResume) {
    notes.push(
      'The resume supplied nothing to quote, so every talking point is an ungrounded prompt for the candidate to answer from memory.',
    );
  } else {
    const quoted = sets.reduce(
      (count, entry) => count + entry.points.reduce((n, point) => n + point.grounding.length, 0),
      0,
    );
    notes.push(
      `Quoted ${quoted} verbatim excerpt(s) across ${sets.length} question(s); each is a literal substring of the resume or of the research snippet the question already cites.`,
    );
  }

  const repeatedResearch = sets.reduce(
    (count, entry) =>
      count +
      entry.points.reduce(
        (n, point) => n + point.grounding.filter((grounding) => grounding.kind === 'research').length,
        0,
      ),
    0,
  );
  if (repeatedResearch > 0) {
    notes.push(
      `Repeated ${repeatedResearch} research excerpt(s) the question already quoted; no new company detail was introduced.`,
    );
  } else {
    notes.push(
      'No company detail is quoted: no question in this set carried a verified research excerpt.',
    );
  }

  notes.push(
    'Talking points are assembled from fixed templates and text taken word-for-word from the resume and the research result. No LLM was used and nothing was rephrased.',
  );

  const result: TalkingPointsResult = { sets, notes };
  assertTalkingPointsVerbatim(result, text, questions);
  return result;
}

/**
 * The value `isGroundingVerbatim` is handed when checking a resume grounding.
 *
 * This step is only given the question set, never the original `ResearchResult`, so
 * it has no snippet to check a research excerpt against. Rather than reconstruct a
 * snippet out of the very excerpts it is trying to verify — a check that would pass
 * no matter what — research groundings are checked by identity against the question
 * that carried them (see `assertTalkingPointsVerbatim`). An empty research result
 * makes `isGroundingVerbatim` apply its resume rule and nothing else.
 */
const NO_RESEARCH: ResearchResult = {
  company: '',
  role: '',
  status: 'no_info',
  whatTheyDo: [],
  recentInfo: [],
  roleFocus: [],
  sources: [],
  queries: [],
  notes: [],
};

/**
 * The resume excerpts a point quotes. A skill token is a name, not a claim, so it is
 * deliberately included: repeating "TypeScript" is not a story told twice.
 */
function pointResumeExcerpts(point: TalkingPoint): string[] {
  return point.grounding
    .filter((grounding) => grounding.kind === 'resume')
    .map((grounding) => grounding.excerpt);
}

/**
 * A story cannot be told twice.
 *
 * In a STAR arc the three beats that describe the work — Task, Action and Result —
 * must quote pairwise disjoint excerpts, because a Result that restates the Action
 * is one talking point wearing two labels and leaves the arc with nothing to say
 * about the outcome. Situation is exempt: it answers "where were you", which is a
 * different question from "what did you do", and a heading that also appears inside
 * a bullet is not a repetition of the story.
 *
 * In a `bullets` set the same rule covers every point, applied to claims only: a
 * skill token ("Kubernetes") is a name the resume lists and may be mentioned in any
 * number of answers, while a run of prose told twice is padding rather than a second
 * story.
 *
 * Only quotes `isGroundingVerbatim` already accepted are inspected, because an
 * excerpt absent from the resume is a violated invariant of its own and is reported
 * as such above.
 */
function assertNoRepeatedExcerpt(entry: TalkingPointSet, resumeText: string): void {
  const starBeats: readonly (StarLabel | null)[] = ['task', 'action', 'result'];
  const seen = new Map<string, number>();

  for (const [index, point] of entry.points.entries()) {
    if (entry.format === 'star' && !starBeats.includes(point.label)) continue;

    for (const excerpt of pointResumeExcerpts(point)) {
      if (!resumeText.includes(excerpt)) continue;
      if (entry.format === 'bullets' && !isClaimExcerpt(excerpt)) continue;

      const first = seen.get(excerpt);
      if (first !== undefined) {
        throw new Error(
          `talking point invariant violated: resume excerpt "${excerpt}" is quoted by beat ${first} and beat ${index}`,
        );
      }
      seen.set(excerpt, index);
    }
  }
}

/**
 * Whether an excerpt is a claim rather than a bare skill token.
 *
 * A skill is a name the resume lists ("Kubernetes") and may be mentioned in any
 * number of answers; a claim is a run of prose, and telling it twice is padding
 * rather than a second story. The boundary is the length/word gate the rest of the
 * module already applies to a candidate excerpt, so a quoted claim is recognised
 * here exactly as the extractor recognised it.
 */
function isClaimExcerpt(excerpt: string): boolean {
  return (
    excerpt.length >= MIN_CLAIM_CHARS &&
    excerpt.split(/\s+/).filter((word) => word.length > 0).length >= MIN_CLAIM_WORDS
  );
}

/**
 * Internal invariant self-check, mirroring `assertGroundingIsVerbatim` in the
 * question step. This throws rather than passing silently — a violated invariant
 * means a talking point is quoting something its source never said, or a STAR arc is
 * malformed.
 *
 * Resume groundings are checked with the shared `isGroundingVerbatim`, so a resume
 * excerpt that is not a literal substring of the resume fails here exactly as it
 * would in the question step. Research groundings cannot be checked that way — the
 * snippet lives in the research result, which this step is not given — so they are
 * checked by identity instead: a talking point may only repeat a research fact that
 * the question it belongs to already quoted, character for character. That step can
 * only pass a fact the WAY-122 generator already verified against its snippet, so it
 * is the strongest check available without re-plumbing the research result through.
 *
 * Finally, no set may quote the same resume excerpt in two of its points — see
 * `assertNoRepeatedExcerpt`.
 */
function assertTalkingPointsVerbatim(
  result: TalkingPointsResult,
  resumeText: string,
  questions: readonly (GeneratedQuestion | undefined)[],
): void {
  for (const entry of result.sets) {
    if (entry.points.length < MIN_POINTS || entry.points.length > MAX_POINTS) {
      throw new Error(
        `talking point invariant violated: a set has ${entry.points.length} point(s), expected ${MIN_POINTS}-${MAX_POINTS}`,
      );
    }

    if (entry.format === 'star') {
      if (entry.points.length !== STAR_ORDER.length) {
        throw new Error('talking point invariant violated: a STAR set does not have four points');
      }
      entry.points.forEach((point, index) => {
        const expected = STAR_ORDER[index];
        if (point.label !== expected) {
          throw new Error(
            `talking point invariant violated: STAR set is out of order at index ${index}`,
          );
        }
        if (!point.text.startsWith(STAR_PREFIX[expected])) {
          throw new Error('talking point invariant violated: a STAR point does not name its beat');
        }
      });
    } else if (entry.points.some((point) => point.label !== null)) {
      throw new Error('talking point invariant violated: a non-STAR set carries a STAR label');
    }

    assertNoRepeatedExcerpt(entry, resumeText);

    for (const point of entry.points) {
      if (point.text.trim().length === 0) {
        throw new Error('talking point invariant violated: emitted an empty talking point');
      }

      const question = questions[entry.questionIndex];
      const owned = Array.isArray(question?.grounding) ? question.grounding : [];

      for (const grounding of point.grounding) {
        if (grounding.kind === 'resume') {
          if (!isGroundingVerbatim(grounding, resumeText, NO_RESEARCH)) {
            throw new Error(
              'talking point invariant violated: a resume grounding is not a verbatim substring of the resume',
            );
          }
        } else {
          // The fact must be one the question already quoted, exactly — not a new
          // one, and not a reworded version of one.
          const repeated = owned.some(
            (candidate) =>
              candidate.kind === 'research' &&
              candidate.excerpt === grounding.excerpt &&
              candidate.sourceIndex === grounding.sourceIndex &&
              candidate.url === grounding.url,
          );
          if (!repeated) {
            throw new Error(
              'talking point invariant violated: quoted a research fact the question did not carry',
            );
          }
        }
        if (!point.text.includes(sanitizeForQuote(grounding.excerpt))) {
          throw new Error(
            'talking point invariant violated: a grounding is not quoted in the text it belongs to',
          );
        }
      }
    }
  }
}
