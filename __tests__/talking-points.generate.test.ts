/**
 * WAY-123 acceptance: STAR-shaped talking points.
 *
 * The rule under test is the one the whole feature rests on: TALKING POINTS QUOTE,
 * THEY DO NOT INVENT. A talking point makes no LLM call, so every excerpt it puts in
 * front of a candidate has to be a literal substring of the resume, or a research
 * excerpt the *question* already quoted. A STAR beat with no evidence says so
 * instead of being completed from imagination.
 *
 * Everything here is hermetic: a hand-built `ResearchResult`, a fictional resume, no
 * provider, no network, no database, no clock.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { generateQuestions } from '@/lib/questions/generate';
import { generateTalkingPoints, MAX_POINTS, MIN_POINTS, STAR_ORDER } from '@/lib/questions/talking-points';
import { sanitizeForQuote } from '@/lib/questions/generate';
import type { TalkingPointsResult } from '@/lib/questions/types';
import {
  EMPTY_RESUME,
  RESEARCH_ONLY_TOKENS,
  RESUME_SKILLS,
  RESUME_TEXT,
  groundedResearch,
  noInfoResearch,
} from './fixtures/question-gen';

const MAIN = generateTalkingPoints(
  RESUME_TEXT,
  generateQuestions(RESUME_TEXT, groundedResearch()),
);

function lower(value: string): string {
  return value.toLowerCase();
}

/** Every point in every set, with the set it belongs to. */
function allPoints(result: TalkingPointsResult) {
  return result.sets.flatMap((set) => set.points.map((point) => ({ set, point })));
}

function resumeExcerpts(result: TalkingPointsResult): string[] {
  return allPoints(result).flatMap(({ point }) =>
    point.grounding.filter((g) => g.kind === 'resume').map((g) => g.excerpt),
  );
}

describe('generateTalkingPoints — one set per question', () => {
  const questions = generateQuestions(RESUME_TEXT, groundedResearch());

  it('returns exactly one set per question, in order, with matching index and category', () => {
    expect(MAIN.sets.length).toBe(questions.questions.length);
    MAIN.sets.forEach((set, index) => {
      expect(set.questionIndex).toBe(index);
      expect(set.category).toBe(questions.questions[index].category);
    });
  });

  it('gives every set between MIN_POINTS and MAX_POINTS points, none of them empty', () => {
    expect(MAIN.sets.length).toBeGreaterThan(0);
    for (const set of MAIN.sets) {
      expect(set.points.length, `set ${set.questionIndex}`).toBeGreaterThanOrEqual(MIN_POINTS);
      expect(set.points.length, `set ${set.questionIndex}`).toBeLessThanOrEqual(MAX_POINTS);
      for (const point of set.points) {
        expect(point.text.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('echoes MIN_POINTS/MAX_POINTS as the same numbers the assertions use', () => {
    expect(MIN_POINTS).toBe(2);
    expect(MAX_POINTS).toBe(4);
    expect(STAR_ORDER).toEqual(['situation', 'task', 'action', 'result']);
  });
});

describe('generateTalkingPoints — behavioral sets are STAR', () => {
  const behavioral = MAIN.sets.filter((set) => set.category === 'behavioral');

  it('exists at least one behavioral set', () => {
    expect(behavioral.length).toBeGreaterThan(0);
  });

  it('labels every behavioral set as star with exactly four beats in order', () => {
    for (const set of behavioral) {
      expect(set.format, `set ${set.questionIndex}`).toBe('star');
      expect(set.points.length).toBe(STAR_ORDER.length);
      expect(set.points.map((point) => point.label)).toEqual([...STAR_ORDER]);
    }
  });

  it('starts each point text with its own capitalised label', () => {
    const prefix: Record<string, string> = {
      situation: 'Situation:',
      task: 'Task:',
      action: 'Action:',
      result: 'Result:',
    };
    for (const set of behavioral) {
      for (const point of set.points) {
        expect(point.label).not.toBeNull();
        expect(point.text.startsWith(prefix[point.label as string])).toBe(true);
      }
    }
  });

  it('uses label null for every non-behavioral point', () => {
    for (const set of MAIN.sets.filter((entry) => entry.category !== 'behavioral')) {
      expect(set.format, `set ${set.questionIndex}`).toBe('bullets');
      for (const point of set.points) expect(point.label).toBeNull();
    }
  });
});

describe('generateTalkingPoints — every set quotes the resume', () => {
  it('gives every set at least one resume grounding', () => {
    for (const set of MAIN.sets) {
      const resume = set.points.flatMap((point) =>
        point.grounding.filter((g) => g.kind === 'resume'),
      );
      expect(resume.length, `${set.category} set ${set.questionIndex}`).toBeGreaterThan(0);
    }
  });

  it('proves every resume excerpt is a literal substring of the resume', () => {
    const excerpts = resumeExcerpts(MAIN);
    expect(excerpts.length).toBeGreaterThan(0);
    for (const excerpt of excerpts) {
      expect(RESUME_TEXT).toContain(excerpt);
    }
  });

  it('quotes that excerpt, sanitized, inside the point that carries it', () => {
    for (const { point } of allPoints(MAIN)) {
      for (const grounding of point.grounding) {
        expect(point.text).toContain(sanitizeForQuote(grounding.excerpt));
      }
    }
  });
});

describe('generateTalkingPoints — fixture terms appear', () => {
  it('contains at least one fixture term across the joined text', () => {
    const joined = allPoints(MAIN)
      .map(({ point }) => point.text)
      .join(' ');
    const terms = ['Loomis Freight Systems', 'billing service', '40%'];
    expect(terms.some((term) => joined.includes(term))).toBe(true);
  });

  it('has a behavioral Situation quoting an employer heading', () => {
    const situations = MAIN.sets
      .filter((set) => set.category === 'behavioral')
      .map((set) => set.points.find((point) => point.label === 'situation'))
      .filter((point): point is NonNullable<typeof point> => point !== undefined);

    expect(situations.length).toBeGreaterThan(0);
    expect(
      situations.some(
        (point) =>
          point.text.includes('Loomis Freight Systems') ||
          point.text.includes('Cascade Data Works'),
      ),
    ).toBe(true);
  });

  it('has a Result carrying a resume metric', () => {
    const results = MAIN.sets
      .filter((set) => set.category === 'behavioral')
      .map((set) => set.points.find((point) => point.label === 'result'))
      .filter((point): point is NonNullable<typeof point> => point !== undefined);

    expect(results.some((point) => point.text.includes('40%') || point.text.includes('60%'))).toBe(
      true,
    );
    // The metric is a resume slice, not a number we computed.
    for (const point of results) {
      if (point.label !== 'result') continue;
      for (const grounding of point.grounding) {
        expect(RESUME_TEXT).toContain(grounding.excerpt);
      }
    }
  });

  it('names the skill in every technical set built from a resume skill', () => {
    const built = MAIN.sets.filter((set) => {
      if (set.category !== 'technical') return false;
      const anchor = set.points
        .flatMap((point) => point.grounding)
        .find((g) => g.kind === 'resume' && (RESUME_SKILLS as readonly string[]).includes(g.excerpt));
      return anchor !== undefined;
    });

    expect(built.length).toBeGreaterThan(0);
    for (const set of built) {
      const skill = set.points
        .flatMap((point) => point.grounding)
        .map((g) => g.excerpt)
        .find((excerpt) => (RESUME_SKILLS as readonly string[]).includes(excerpt));
      expect(skill, `set ${set.questionIndex}`).toBeDefined();
      expect(set.points.some((point) => point.text.includes(skill as string))).toBe(true);
    }
  });
});

describe('generateTalkingPoints — no made-up research', () => {
  const set = generateTalkingPoints(RESUME_TEXT, generateQuestions(RESUME_TEXT, noInfoResearch()));

  it('carries zero research groundings', () => {
    const research = allPoints(set).flatMap(({ point }) =>
      point.grounding.filter((g) => g.kind === 'research'),
    );
    expect(research).toEqual([]);
  });

  it('contains no research-only token anywhere in its text', () => {
    const serialized = lower(JSON.stringify(set));
    for (const token of RESEARCH_ONLY_TOKENS) {
      expect(serialized).not.toContain(lower(token));
    }
    // Sanity-check the sweep itself: a token WOULD be caught if it leaked in.
    expect(lower(JSON.stringify({ injected: RESEARCH_ONLY_TOKENS[0] }))).toContain(
      lower(RESEARCH_ONLY_TOKENS[0]),
    );
  });
});

describe('generateTalkingPoints — empty resume', () => {
  const questions = generateQuestions(EMPTY_RESUME, groundedResearch());
  const set = generateTalkingPoints(EMPTY_RESUME, questions);

  it('does not throw and still returns one set per question', () => {
    expect(() => generateTalkingPoints(EMPTY_RESUME, questions)).not.toThrow();
    expect(set.sets.length).toBe(questions.questions.length);
  });

  it('keeps every set at 2-4 points with every grounding array empty', () => {
    for (const entry of set.sets) {
      expect(entry.points.length).toBeGreaterThanOrEqual(MIN_POINTS);
      expect(entry.points.length).toBeLessThanOrEqual(MAX_POINTS);
      for (const point of entry.points) {
        expect(point.text.trim().length).toBeGreaterThan(0);
        expect(point.grounding).toEqual([]);
      }
    }
  });

  it('says in its notes that the resume gave nothing to quote', () => {
    expect(lower(set.notes.join(' '))).toMatch(/resume supplied nothing to quote/);
  });
});

describe('generateTalkingPoints — purity, determinism and bad input', () => {
  it('is deterministic — the same inputs produce deeply equal output', () => {
    const again = generateTalkingPoints(
      RESUME_TEXT,
      generateQuestions(RESUME_TEXT, groundedResearch()),
    );
    expect(again).toEqual(MAIN);
  });

  it('treats a missing question set as "nothing to build points for"', () => {
    const empty = generateTalkingPoints(RESUME_TEXT, undefined as never);
    expect(empty.sets).toEqual([]);
    expect(empty.notes.length).toBeGreaterThan(0);
  });

  it('only ever repeats a research fact its own question already quoted', () => {
    const questions = generateQuestions(RESUME_TEXT, groundedResearch());

    for (const set of MAIN.sets) {
      const owned = questions.questions[set.questionIndex].grounding;
      for (const { point } of allPoints(MAIN).filter((entry) => entry.set === set)) {
        for (const grounding of point.grounding) {
          if (grounding.kind !== 'research') continue;
          expect(
            owned.some(
              (candidate) =>
                candidate.kind === 'research' &&
                candidate.excerpt === grounding.excerpt &&
                candidate.sourceIndex === grounding.sourceIndex &&
                candidate.url === grounding.url,
            ),
            `set ${set.questionIndex} quoted a research fact its question did not carry`,
          ).toBe(true);
        }
      }
    }
  });

  it('does not throw on a question set with no questions', () => {
    const bare = { ...generateQuestions(RESUME_TEXT, groundedResearch()), questions: [] };
    expect(() => generateTalkingPoints(RESUME_TEXT, bare)).not.toThrow();
    expect(generateTalkingPoints(RESUME_TEXT, bare).sets).toEqual([]);
  });

  it('does not throw when the resume argument is not a string', () => {
    const questions = generateQuestions(RESUME_TEXT, groundedResearch());
    expect(() => generateTalkingPoints(undefined as never, questions)).not.toThrow();
    const set = generateTalkingPoints(undefined as never, questions);
    expect(set.sets.length).toBe(questions.questions.length);
    for (const entry of set.sets) {
      expect(entry.points.length).toBeGreaterThanOrEqual(MIN_POINTS);
      for (const point of entry.points) expect(point.grounding).toEqual([]);
    }
  });
});

/**
 * The privacy counterpart to the same sweep in `questions.generate.test.ts`. This
 * step is new, so it gets its own copy rather than relying on the older list — a
 * file added later is exactly the one a list of filenames would miss.
 */
describe('lib/questions/talking-points.ts — no logging, network, DB, or clock', () => {
  it('uses no console, network, database, clock or randomness', () => {
    const source = readFileSync(
      join(process.cwd(), 'lib', 'questions', 'talking-points.ts'),
      'utf8',
    );

    expect(source).not.toMatch(/\bconsole\s*\./);
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/\bDate\s*\.\s*now\b/);
    expect(source).not.toMatch(/\bnew\s+Date\b/);
    expect(source).not.toMatch(/\bMath\s*\.\s*random\b/);
    expect(source).not.toMatch(/from\s+'pg'/);
    expect(source).not.toMatch(/\bprocess\s*\.\s*env\b/);
    expect(source).not.toMatch(/openai|anthropic|langchain/i);
    // The list above is only meaningful if it can match something.
    expect('console.log(1)').toMatch(/\bconsole\s*\./);
  });
});
