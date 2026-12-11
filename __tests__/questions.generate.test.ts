/**
 * WAY-122 acceptance: the question generator.
 *
 * The through-line of these tests is the same one the research step is built on:
 * QUESTIONS QUOTE, THEY DO NOT INVENT. The generator makes no LLM call, so every
 * excerpt it puts in front of a candidate has to be a literal substring of the
 * resume or of the snippet of the source it cites. Those two invariants are asserted
 * for every grounding on every question, on both the grounded and the no-info path.
 *
 * Everything here is hermetic: a hand-built `ResearchResult` and a fictional resume.
 * No provider, no network, no database, no clock.
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  MAX_QUESTIONS,
  MIN_PER_CATEGORY,
  MIN_QUESTIONS,
  generateQuestions,
} from '@/lib/questions/generate';
import type { QuestionCategory, QuestionSet } from '@/lib/questions/types';
import type { ResearchResult } from '@/lib/research/types';
import {
  COMPANY,
  EMPTY_RESUME,
  QUANTIFIED_CLAIM,
  RESEARCH_ONLY_TOKENS,
  RESUME_SKILLS,
  RESUME_TEXT,
  ROLE,
  SKILL_WITH_NO_RESEARCH_CITATION,
  groundedResearch,
  noInfoResearch,
} from './fixtures/question-gen';

const CATEGORIES: readonly QuestionCategory[] = ['behavioral', 'technical', 'company_fit'];

function questionsOf(set: QuestionSet, category: QuestionCategory) {
  return set.questions.filter((question) => question.category === category);
}

function lower(value: string): string {
  return value.toLowerCase();
}

/** Every grounding in a set, with the question it belongs to, for the sweeps below. */
function allGroundings(set: QuestionSet) {
  return set.questions.flatMap((question) =>
    question.grounding.map((grounding) => ({ question, grounding })),
  );
}

describe('generateQuestions — constants', () => {
  it('exports the documented bounds', () => {
    expect(MIN_QUESTIONS).toBe(8);
    expect(MAX_QUESTIONS).toBe(12);
    expect(MIN_PER_CATEGORY).toBe(2);
    // The per-category floors must fit inside the overall minimum, otherwise the two
    // rules could not both be honoured on a thin input.
    expect(MIN_QUESTIONS).toBeGreaterThanOrEqual(MIN_PER_CATEGORY * CATEGORIES.length);
    expect(MAX_QUESTIONS).toBeGreaterThanOrEqual(MIN_QUESTIONS);
  });
});

describe('generateQuestions — grounded resume and research', () => {
  const set = generateQuestions(RESUME_TEXT, groundedResearch());

  it('returns between MIN_QUESTIONS and MAX_QUESTIONS questions', () => {
    expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(set.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
  });

  it('covers all three categories, each at or above MIN_PER_CATEGORY', () => {
    for (const category of CATEGORIES) {
      expect(questionsOf(set, category).length).toBeGreaterThanOrEqual(MIN_PER_CATEGORY);
    }
  });

  it('emits no empty text and no duplicate text', () => {
    const texts = set.questions.map((question) => question.text);
    for (const text of texts) expect(text.trim().length).toBeGreaterThan(0);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('gives every category at least one grounded question', () => {
    for (const category of CATEGORIES) {
      const grounded = questionsOf(set, category).filter(
        (question) => question.grounding.length > 0,
      );
      expect(grounded.length, `${category} should have a grounded question`).toBeGreaterThan(0);
    }
  });

  it('proves every resume excerpt is a literal substring of the resume', () => {
    const resumeGroundings = allGroundings(set).filter(
      (entry) => entry.grounding.kind === 'resume',
    );
    expect(resumeGroundings.length).toBeGreaterThan(0);

    for (const { grounding } of resumeGroundings) {
      // The anti-fabrication assertion: the resume literally contains the excerpt.
      expect(RESUME_TEXT).toContain(grounding.excerpt);
    }
  });

  it('proves every research excerpt is a literal substring of the snippet it cites', () => {
    const research = groundedResearch();
    const researchGroundings = allGroundings(set).filter(
      (entry) => entry.grounding.kind === 'research',
    );
    expect(researchGroundings.length).toBeGreaterThan(0);

    for (const { grounding } of researchGroundings) {
      if (grounding.kind !== 'research') throw new Error('unreachable');

      expect(Number.isInteger(grounding.sourceIndex)).toBe(true);
      expect(grounding.sourceIndex).toBeGreaterThanOrEqual(0);
      expect(grounding.sourceIndex).toBeLessThan(research.sources.length);

      const source = research.sources[grounding.sourceIndex];
      expect(source.snippet).toContain(grounding.excerpt);
      // The cited URL is the URL of the source at that index — not some other source's.
      expect(grounding.url).toBe(source.url);
      expect(grounding.url).toMatch(/^https:\/\//);
    }
  });

  it('asks a STAR question about the quantified resume claim', () => {
    const behavioral = questionsOf(set, 'behavioral');
    const withMetric = behavioral.filter((question) => question.text.includes('40%'));

    expect(withMetric.length).toBeGreaterThan(0);
    // The metric is quoted from the resume, not paraphrased into "improved latency".
    expect(withMetric[0].text).toContain(QUANTIFIED_CLAIM);
    expect(withMetric[0].grounding).toEqual([{ kind: 'resume', excerpt: QUANTIFIED_CLAIM }]);
  });

  it('names a real resume skill in a technical question', () => {
    const technical = questionsOf(set, 'technical');
    const named = RESUME_SKILLS.filter((skill) =>
      technical.some((question) => question.text.includes(skill)),
    );

    expect(named.length).toBeGreaterThan(0);
    for (const skill of named) {
      expect(RESUME_TEXT).toContain(skill);
    }
    // The quoted skill is the resume's own casing, sliced out of the resume.
    const skillGroundings = allGroundings(set).filter(
      (entry) => entry.grounding.kind === 'resume' && RESUME_SKILLS.includes(entry.grounding.excerpt as never),
    );
    expect(skillGroundings.length).toBeGreaterThan(0);
  });

  it('quotes a research fact in a company-fit question and asks why it appeals', () => {
    const companyFit = questionsOf(set, 'company_fit');
    const quoting = companyFit.filter((question) =>
      question.grounding.some((grounding) => grounding.kind === 'research'),
    );

    expect(quoting.length).toBeGreaterThan(0);
    expect(quoting[0].text).toContain('why does that appeal to you?');
    expect(quoting[0].text).toContain(COMPANY);
  });

  it('asks the why-this-company-and-role question', () => {
    const companyFit = questionsOf(set, 'company_fit');
    expect(
      companyFit.some((question) => question.text.startsWith(`Why ${COMPANY}, and why this ${ROLE} role?`)),
    ).toBe(true);
  });

  it('echoes the research company and role, and never parses them out of the resume', () => {
    expect(set.company).toBe(COMPANY);
    expect(set.role).toBe(ROLE);
  });

  it('is deterministic — the same inputs produce byte-identical output', () => {
    const again = generateQuestions(RESUME_TEXT, groundedResearch());
    expect(again).toEqual(set);
  });

  it('puts the role-focus fact in a technical question, not the company-fit section', () => {
    const technical = questionsOf(set, 'technical');
    const quotingRole = technical.filter((question) =>
      question.grounding.some(
        (grounding) => grounding.kind === 'research' && grounding.excerpt.includes('shipment tracking'),
      ),
    );

    expect(quotingRole.length).toBeGreaterThan(0);
  });
});

describe('generateQuestions — no verified research', () => {
  const set = generateQuestions(RESUME_TEXT, noInfoResearch());

  it('still returns a full-sized set across all three categories', () => {
    expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(set.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    for (const category of CATEGORIES) {
      expect(questionsOf(set, category).length).toBeGreaterThanOrEqual(MIN_PER_CATEGORY);
    }
  });

  it('carries zero research groundings', () => {
    expect(allGroundings(set).filter((entry) => entry.grounding.kind === 'research')).toEqual([]);
  });

  it('contains no company fact that the research never returned', () => {
    const serialized = lower(JSON.stringify(set));
    for (const token of RESEARCH_ONLY_TOKENS) {
      expect(serialized).not.toContain(lower(token));
    }

    // Sanity-check the sweep itself: a token WOULD be caught if it leaked in.
    expect(lower(JSON.stringify({ injected: RESEARCH_ONLY_TOKENS[0] }))).toContain(
      lower(RESEARCH_ONLY_TOKENS[0]),
    );
  });

  it('says in its notes that no verified research was available', () => {
    const notes = lower(set.notes.join(' '));
    expect(notes).toMatch(/no verified company research/);
  });

  it('falls back to the same skill question shape, grounded only in the resume', () => {
    const technical = questionsOf(set, 'technical');
    const withSkill = technical.filter((question) =>
      question.text.includes(SKILL_WITH_NO_RESEARCH_CITATION),
    );

    expect(withSkill.length).toBeGreaterThan(0);
    for (const question of withSkill) {
      expect(question.grounding).toEqual([
        { kind: 'resume', excerpt: SKILL_WITH_NO_RESEARCH_CITATION },
      ]);
    }
  });
});

describe('generateQuestions — thin resume', () => {
  // A resume with no bullet lines at all, and one with a single prose line: neither
  // can supply the 4+ candidates a full behavioral section would need, so the
  // remainder must come from the generic pool.
  for (const [label, resume] of [
    ['an empty resume', EMPTY_RESUME],
    ['a whitespace-only resume', '   \n\n  \t '],
    ['a prose resume with no bullets', 'I worked at a company and did some things there.'],
  ] as const) {
    it(`meets every floor for ${label}`, () => {
      const set = generateQuestions(resume, groundedResearch());

      expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
      expect(set.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
      for (const category of CATEGORIES) {
        expect(questionsOf(set, category).length).toBeGreaterThanOrEqual(MIN_PER_CATEGORY);
      }
      for (const question of set.questions) {
        expect(question.text.trim().length).toBeGreaterThan(0);
      }
    });
  }

  it('claims nothing about a resume it cannot read', () => {
    const set = generateQuestions(EMPTY_RESUME, groundedResearch());

    // Nothing quotable, so nothing is claimed: no resume grounding may exist, and no
    // question may imply the candidate wrote something.
    expect(allGroundings(set).filter((entry) => entry.grounding.kind === 'resume')).toEqual([]);
    expect(set.questions.some((question) => question.text.includes('You wrote'))).toBe(false);
    expect(allGroundings(set).filter((entry) => entry.grounding.kind === 'research').length).toBeGreaterThan(0);
  });

  it('quotes a bulletless resume line verbatim when there is one to quote', () => {
    const line = 'I worked at a company and did some things there.';
    const set = generateQuestions(line, groundedResearch());

    // A single line is a legitimate thing to quote — the generator does not invent
    // achievements, but it does fall back to what the candidate actually sent.
    const behavioral = questionsOf(set, 'behavioral');
    const quoting = behavioral.filter((question) =>
      question.grounding.some((grounding) => grounding.kind === 'resume'),
    );
    expect(quoting.length).toBeGreaterThan(0);
    expect(quoting[0].text).toContain(line);
    expect(behavioral.length).toBeGreaterThanOrEqual(MIN_PER_CATEGORY);
  });
});

describe('generateQuestions — robustness', () => {
  it('does not throw on a research fact that is not a verbatim excerpt', () => {
    const research = groundedResearch();
    // A paraphrased fact — the shape a bug (or a future LLM) would produce. It must
    // be dropped, never quoted.
    const paraphrased = {
      ...research,
      whatTheyDo: [{ text: 'A global logistics leader', sourceIndex: 0 }],
    };

    const set = generateQuestions(RESUME_TEXT, paraphrased);

    expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(lower(JSON.stringify(set))).not.toContain('global logistics leader');
  });

  it('does not throw on a fact whose sourceIndex is out of range', () => {
    const research = groundedResearch();
    const broken = { ...research, roleFocus: [{ text: 'own the shipment tracking platform and its APIs end to end', sourceIndex: 99 }] };

    expect(() => generateQuestions(RESUME_TEXT, broken)).not.toThrow();
    expect(allGroundings(generateQuestions(RESUME_TEXT, broken)).length).toBeGreaterThan(0);
  });

  it('handles a fact containing a double quote without letting it escape the template', () => {
    const research = groundedResearch();
    const withQuote = {
      ...research,
      whatTheyDo: [{ text: 'built a service called "Atlas" for freight customers', sourceIndex: 1 }],
    };
    // The fact is not a substring of source 1, so it is dropped — and the run still
    // produces a full set with the remaining evidence.
    const set = generateQuestions(RESUME_TEXT, withQuote);
    expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
  });

  it('treats a missing research result as "no research ran" rather than crashing', () => {
    const set = generateQuestions(RESUME_TEXT, undefined as unknown as ResearchResult);

    expect(set.questions.length).toBeGreaterThanOrEqual(MIN_QUESTIONS);
    expect(set.questions.length).toBeLessThanOrEqual(MAX_QUESTIONS);
    expect(allGroundings(set).filter((entry) => entry.grounding.kind === 'research')).toEqual([]);
    expect(set.company).toBe('');
    expect(set.role).toBe('');
    expect(lower(JSON.stringify(set))).not.toContain('freight');
  });

  it('treats a research status outside the known set as unverifiable', () => {
    // The shape a version skew would produce. `status` gates every research fact, so
    // an unrecognised value must fail closed.
    const skewed = {
      ...groundedResearch(),
      status: 'maybe' as unknown as ResearchResult['status'],
    };

    const set = generateQuestions(RESUME_TEXT, skewed);

    expect(allGroundings(set).filter((entry) => entry.grounding.kind === 'research')).toEqual([]);
    expect(lower(JSON.stringify(set))).not.toContain('freight');
  });
});

/**
 * The privacy/portability counterpart to `__tests__/resume-privacy.test.ts`: this
 * step receives raw resume text, so the modules that touch it must not be able to log
 * it, phone home, or reach for a database. A grep is the right tool here — an import
 * a reviewer would miss is exactly what this catches.
 */
describe('lib/questions — no logging, network, DB, or clock', () => {
  const files = ['types.ts', 'resume-details.ts', 'generate.ts', 'index.ts'];

  it.each(files)('%s uses no console and no network', (file) => {
    const source = readFileSync(join(process.cwd(), 'lib', 'questions', file), 'utf8');

    expect(source).not.toMatch(/\bconsole\s*\./);
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/\bDate\s*\.\s*now\b/);
    expect(source).not.toMatch(/\bMath\s*\.\s*random\b/);
    expect(source).not.toMatch(/from\s+'pg'/);
    expect(source).not.toMatch(/\bprocess\s*\.\s*env\b/);
    expect(source).not.toMatch(/openai|anthropic|langchain/i);
    // The list above is only meaningful if it can match something.
    expect('console.log(1)').toMatch(/\bconsole\s*\./);
  });
});
