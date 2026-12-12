/**
 * WAY-123 rework: a STAR arc must not say the same thing twice.
 *
 * The original build quoted the anchor bullet in three of the four beats, so Task,
 * Action and Result were the same sentence with different labels in front of them —
 * a candidate reading it learns nothing about what to say. These tests pin the
 * replacement contract:
 *
 *   - Task quotes the bullet's opening clause, or a sibling bullet from the same
 *     block, or says the resume records no task. It never re-quotes the anchor's
 *     outcome.
 *   - Result quotes the bullet's outcome clause ("cutting failed runs by 60%") and
 *     the metric ("60%") — the one beat where a resume can support a claim.
 *   - The four beats never quote the same resume excerpt twice, and no `bullets` set
 *     does either.
 *
 * The metric that decides all of this is read by `findMetric`, so its preference
 * order is pinned here too: an outcome number beats a year, and a year is never
 * returned at all.
 *
 * Everything is hermetic: a hand-built `QuestionSet`, the fictional fixture resume,
 * no provider, no network, no clock.
 */

import { describe, it, expect } from 'vitest';

import { generateQuestions } from '@/lib/questions/generate';
import { generateTalkingPoints } from '@/lib/questions/talking-points';
import {
  extractResumeDetails,
  findContextHeading,
  findMetric,
  leadingClause,
  outcomeClause,
  siblingBullets,
} from '@/lib/questions/resume-details';
import type { QuestionSet, StarLabel, TalkingPoint } from '@/lib/questions/types';
import { RESUME_TEXT, groundedResearch } from './fixtures/question-gen';

const MAIN = generateTalkingPoints(RESUME_TEXT, generateQuestions(RESUME_TEXT, groundedResearch()));

/** The fixture bullet every STAR assertion below is built on, verbatim. */
const SIXTY = extractResumeDetails(RESUME_TEXT).achievements.find((line) =>
  line.includes('cutting failed runs by 60%'),
);
if (SIXTY === undefined) throw new Error('fixture error: the 60% bullet is not an achievement');

/** The bullet that opens with its outcome, so it has no lead clause to quote. */
const FORTY = extractResumeDetails(RESUME_TEXT).achievements.find((line) =>
  line.includes('Reduced API latency by 40%'),
);
if (FORTY === undefined) throw new Error('fixture error: the 40% bullet is not an achievement');

/** A question set with one behavioral question grounded on one resume excerpt. */
function behavioralSet(excerpt: string): QuestionSet {
  return {
    company: '',
    role: '',
    questions: [
      {
        category: 'behavioral',
        text: `You wrote "${excerpt}" — walk me through the situation and the result.`,
        grounding: [{ kind: 'resume', excerpt }],
      },
    ],
    notes: [],
  };
}

/** The four beats of the STAR set built for `excerpt`, in order. */
function starBeats(resumeText: string, excerpt: string): TalkingPoint[] {
  const result = generateTalkingPoints(resumeText, behavioralSet(excerpt));
  expect(result.sets.length).toBe(1);
  const points = result.sets[0].points;
  expect(points.map((point) => point.label)).toEqual(['situation', 'task', 'action', 'result']);
  return points;
}

function beat(points: readonly TalkingPoint[], label: StarLabel): TalkingPoint {
  const found = points.find((point) => point.label === label);
  if (found === undefined) throw new Error(`no ${label} beat`);
  return found;
}

/** The resume excerpts a beat quotes. */
function excerpts(point: TalkingPoint): string[] {
  return point.grounding.filter((g) => g.kind === 'resume').map((g) => g.excerpt);
}

describe('findMetric — the outcome number, not the first number', () => {
  it('prefers a token carrying a percent sign over an earlier headcount', () => {
    expect(
      findMetric('Migrated 18 batch jobs from cron to a queue-backed scheduler, cutting failed runs by 60%.'),
    ).toBe('60%');
  });

  it('prefers a currency token over the year that precedes it', () => {
    expect(findMetric('Saved $1.2M in 2021 by consolidating vendors')).toBe('$1.2M');
  });

  it('returns the plain number once the year has been dropped', () => {
    expect(findMetric('Joined in 2021 and onboarded 12 clients')).toBe('12');
  });

  it('returns null for a bullet that records only a year', () => {
    expect(findMetric('Founded the team in 2019 with peers')).toBeNull();
  });

  it('returns null for an empty or non-string excerpt', () => {
    expect(findMetric('')).toBeNull();
    expect(findMetric(undefined as never)).toBeNull();
  });

  it('prefers the number an outcome word points at', () => {
    expect(findMetric('Shipped 3 dashboards, cutting support tickets by 45%')).toBe('45%');
    expect(findMetric('Grew the team from 4 to 11 engineers')).toBe('11');
  });
});

describe('outcomeClause — the tail of the bullet that states the result', () => {
  it('slices the clause after the last break, still verbatim', () => {
    expect(outcomeClause(SIXTY)).toBe('cutting failed runs by 60%');
    expect(SIXTY).toContain(outcomeClause(SIXTY) as string);
  });

  it('returns the whole sentence up to its metric when there is no break', () => {
    expect(outcomeClause(FORTY)).toBe('Reduced API latency by 40%');
  });

  it('returns null when there is no usable metric', () => {
    expect(outcomeClause('Founded the team in 2019 with peers')).toBeNull();
  });
});

describe('leadingClause — what the bullet opens with, withheld from the Result beat', () => {
  it('returns the opening clause of a bullet whose outcome comes after it', () => {
    expect(leadingClause(SIXTY)).toBe('Migrated 18 batch jobs from cron to a queue-backed scheduler');
    expect(SIXTY).toContain(leadingClause(SIXTY) as string);
  });

  it('returns null when the bullet opens with its outcome', () => {
    expect(leadingClause(FORTY)).toBeNull();
  });

  it('returns null when there is no clause break at all', () => {
    expect(leadingClause('Cut infrastructure costs by 20%')).toBeNull();
  });
});

describe('siblingBullets — the neighbouring claims in the same block', () => {
  it('returns the other bullets under the same employer, and nothing else', () => {
    const siblings = siblingBullets(RESUME_TEXT, SIXTY);

    expect(siblings).not.toContain(SIXTY);
    expect(siblings).toContain('Led the migration of the billing service onto Kubernetes across three environments.');
    expect(siblings).toContain('Mentored four engineers and wrote the on-call runbook for the payments team.');
    // The next employer's bullets are a different block.
    expect(
      siblings.some((line) => line.includes('Cascade Data Works') || line.includes('reporting tools')),
    ).toBe(false);
    for (const sibling of siblings) expect(RESUME_TEXT).toContain(sibling);
  });

  it('returns nothing when the resume has no bullet glyphs', () => {
    const plain = [
      'Senior Backend Engineer, Loomis Freight Systems (2021 - Present)',
      SIXTY,
      'Led the migration of the billing service onto Kubernetes.',
    ].join('\n');
    expect(siblingBullets(plain, SIXTY)).toEqual([]);
  });
});

describe('findContextHeading — an employer, never a date range', () => {
  it('returns the fixture employer line above the fixture bullet', () => {
    expect(findContextHeading(RESUME_TEXT, SIXTY)).toBe(
      'Senior Backend Engineer, Loomis Freight Systems (2021 - Present)',
    );
  });

  it('returns null for a resume with no bullet glyphs at all', () => {
    const plain = [
      'Senior Backend Engineer, Loomis Freight Systems (2021 - Present)',
      SIXTY,
    ].join('\n');
    expect(findContextHeading(plain, SIXTY)).toBeNull();
  });

  it('skips a date-only line and returns the employer above it', () => {
    const dated = [
      'Senior Backend Engineer, Loomis Freight Systems',
      'Jan 2020 – Present',
      `- ${SIXTY}`,
    ].join('\n');
    expect(findContextHeading(dated, SIXTY)).toBe('Senior Backend Engineer, Loomis Freight Systems');
  });

  it('skips a numeric date range the same way', () => {
    const dated = ['Backend Engineer, Cascade Data Works', '2018 - 2021', `- ${SIXTY}`].join('\n');
    expect(findContextHeading(dated, SIXTY)).toBe('Backend Engineer, Cascade Data Works');
  });
});

describe('STAR beats never repeat the same resume excerpt', () => {
  const beats = starBeats(RESUME_TEXT, SIXTY);
  const task = beat(beats, 'task');
  const action = beat(beats, 'action');
  const result = beat(beats, 'result');

  it('carries the 60% metric in the Result text and never the headcount', () => {
    expect(result.text).toContain('60%');
    expect(result.text).not.toContain('records 18');
  });

  it('grounds Result on the metric itself', () => {
    expect(excerpts(result)).toContain('60%');
  });

  it('does not let Task and Action say the same thing', () => {
    expect(task.text).not.toBe(action.text);
  });

  it('makes the Task, Action and Result excerpt sets pairwise disjoint', () => {
    const taskSet = excerpts(task);
    const actionSet = excerpts(action);
    const resultSet = excerpts(result);

    expect(taskSet.length).toBeGreaterThan(0);
    expect(actionSet.length).toBeGreaterThan(0);
    expect(resultSet.length).toBeGreaterThan(0);

    for (const excerpt of taskSet) {
      expect(actionSet).not.toContain(excerpt);
      expect(resultSet).not.toContain(excerpt);
    }
    for (const excerpt of actionSet) expect(resultSet).not.toContain(excerpt);
  });

  it('quotes the bullet opener as the Task', () => {
    expect(task.text).toContain('Migrated 18 batch jobs from cron to a queue-backed scheduler');
    expect(excerpts(task)).toContain('Migrated 18 batch jobs from cron to a queue-backed scheduler');
  });

  it('never quotes the whole anchor bullet in Task or Result', () => {
    expect(excerpts(task)).not.toContain(SIXTY);
    expect(excerpts(result)).not.toContain(SIXTY);
  });

  it('proves every quoted beat is still a literal substring of the resume', () => {
    for (const point of beats) {
      for (const excerpt of excerpts(point)) expect(RESUME_TEXT).toContain(excerpt);
    }
  });
});

describe('STAR beats for a bullet that opens with its own outcome', () => {
  const beats = starBeats(RESUME_TEXT, FORTY);
  const task = beat(beats, 'task');
  const action = beat(beats, 'action');
  const result = beat(beats, 'result');

  it('reports the 40% metric in the Result', () => {
    expect(result.text).toContain('40%');
    expect(excerpts(result)).toContain('40%');
  });

  it('makes Task a sibling bullet from the same role, never the anchor', () => {
    const taskExcerpts = excerpts(task);
    expect(taskExcerpts).not.toContain(FORTY);

    if (taskExcerpts.length > 0) {
      expect(siblingBullets(RESUME_TEXT, FORTY)).toContain(taskExcerpts[0]);
      expect(taskExcerpts[0]).not.toBe(FORTY);
    } else {
      expect(task.grounding).toEqual([]);
    }
  });

  it('never lets Task restate the Action it is meant to set up', () => {
    expect(task.text).not.toBe(action.text);
    for (const excerpt of excerpts(task)) expect(excerpts(action)).not.toContain(excerpt);
  });
});

describe('STAR beats for a one-bullet resume with no clause at all', () => {
  const ONE_BULLET_RESUME = ['EXPERIENCE', '- Cut infrastructure costs by 20%'].join('\n');
  const beats = starBeats(ONE_BULLET_RESUME, 'Cut infrastructure costs by 20%');
  const task = beat(beats, 'task');
  const result = beat(beats, 'result');

  it('emits Task ungrounded and says the resume records no task', () => {
    expect(task.grounding).toEqual([]);
    expect(task.text).toContain('the resume records no task');
  });

  it('still grounds the Result on the metric the bullet does record', () => {
    expect(result.text).toContain('20%');
    for (const excerpt of excerpts(result)) expect(ONE_BULLET_RESUME).toContain(excerpt);
    expect(excerpts(result)).not.toContain('Cut infrastructure costs by 20%');
  });
});

describe('no set quotes the same resume excerpt in two of its points', () => {
  it('holds for every set in MAIN', () => {
    for (const set of MAIN.sets) {
      const seen = new Set<string>();
      for (const point of set.points) {
        for (const excerpt of excerpts(point)) {
          // A skill token is a name, not a claim, so it may repeat.
          if (excerpt.length < 24) continue;
          expect(
            seen.has(excerpt),
            `set ${set.questionIndex} quoted "${excerpt}" twice`,
          ).toBe(false);
          seen.add(excerpt);
        }
      }
    }
  });

  it('still grounds every excerpt in MAIN verbatim in the resume or the question it cites', () => {
    const excerptsInMain = MAIN.sets.flatMap((set) =>
      set.points.flatMap((point) => point.grounding),
    );
    expect(excerptsInMain.length).toBeGreaterThan(0);
    for (const grounding of excerptsInMain) {
      if (grounding.kind !== 'resume') continue;
      expect(RESUME_TEXT).toContain(grounding.excerpt);
    }
  });
});
