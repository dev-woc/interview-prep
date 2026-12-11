/**
 * Fixtures for the WAY-122 question-generation tests.
 *
 * Both fixtures are hand-built and entirely fictional. The research fixture is built
 * the way `lib/research/research.ts` builds one — every fact is sliced OUT of the
 * snippet it cites, with `sourceIndex` pointing at that snippet — so the
 * anti-fabrication assertions in `__tests__/questions.generate.test.ts` are
 * meaningful. `factFrom` slices by locating the phrase first and throws at module
 * load if it is absent, so a typo here fails loudly instead of quietly producing a
 * fact that would make the test pass for the wrong reason.
 *
 * The phrasing follows the Northwind style of `__tests__/research.grounded.test.ts`.
 * Nothing here refers to a real company, person, or job posting.
 */

import type { ResearchFact, ResearchResult, ResearchSource } from '@/lib/research/types';

export const COMPANY = 'Northwind Trading Company';
export const ROLE = 'Senior Backend Engineer';

/** The exact phrase the behavioral assertions look for, so fixture and test agree. */
export const QUANTIFIED_CLAIM =
  'Reduced API latency by 40% by adding a caching layer to the billing service.';

/** Tools the resume really names. The tests assert the generator can quote these. */
export const RESUME_SKILLS = ['TypeScript', 'Postgres', 'Kubernetes', 'React'] as const;

/** The skill with no citation anywhere in the research, used for the no_info run. */
export const SKILL_WITH_NO_RESEARCH_CITATION = 'Kubernetes';

/**
 * A fictional resume with the three things the generator keys on:
 *
 *   - quantified bullets (a digit, `%` or `$`),
 *   - named tools from `TECH_TERMS`,
 *   - bullets with no number at all, for the non-quantified fallback.
 *
 * Only bullets are quotable, so the header, the employer lines, the "SKILLS" list and
 * the education line are deliberately left unbulleted: they are not something the
 * candidate claims to have done, and quoting "TypeScript, Postgres, Kubernetes"
 * back at them as an achievement would misrepresent the resume.
 */
export const RESUME_TEXT = [
  'Jordan Averill',
  'jordan.averill@example.com | Portland, OR',
  '',
  'EXPERIENCE',
  '',
  'Senior Backend Engineer, Loomis Freight Systems (2021 - Present)',
  `- ${QUANTIFIED_CLAIM}`,
  '- Migrated 18 batch jobs from cron to a queue-backed scheduler, cutting failed runs by 60%.',
  '- Led the migration of the billing service onto Kubernetes across three environments.',
  '- Mentored four engineers and wrote the on-call runbook for the payments team.',
  '',
  'Backend Engineer, Cascade Data Works (2018 - 2021)',
  '- Built internal reporting tools in TypeScript and moved the analytics warehouse to Postgres.',
  '- Shipped a customer dashboard in React used by 300 accounts.',
  '',
  'SKILLS',
  'TypeScript, Postgres, Kubernetes, React, GraphQL',
  '',
  'EDUCATION',
  'BSc Computer Science, 2017',
].join('\n');

/**
 * The verbatim source snippets. Facts below are sliced out of these strings, so each
 * fact is a substring of its snippet by construction.
 */
export const SOURCES: ResearchSource[] = [
  {
    title: 'Northwind Trading Company',
    url: 'https://example.com/northwind',
    snippet:
      'Northwind Trading Company is a freight forwarding business that operates warehouses along the eastern seaboard.',
    publishedDate: null,
  },
  {
    title: 'Northwind Trading Company builds a tracking platform',
    url: 'https://news.example.org/northwind-platform',
    snippet:
      'Northwind Trading Company said it is building a shipment tracking platform for its freight customers.',
    publishedDate: '2026-10-14',
  },
  {
    title: 'Senior Backend Engineer at Northwind Trading Company',
    url: 'https://jobs.example.org/northwind-senior-backend-engineer',
    snippet:
      'The senior backend engineer will own the shipment tracking platform and its APIs end to end.',
    publishedDate: null,
  },
];

/**
 * Locate a phrase inside the snippet it is cited to and slice out exactly that run of
 * characters. The returned `text` is therefore a literal substring of
 * `SOURCES[sourceIndex].snippet`, which is the invariant the way-121 step guarantees.
 */
function factFrom(sourceIndex: number, phrase: string): ResearchFact {
  const snippet = SOURCES[sourceIndex].snippet;
  const start = snippet.indexOf(phrase);
  if (start < 0 || phrase.length === 0) {
    throw new Error(`fixture error: "${phrase}" is not in source ${sourceIndex}`);
  }
  return { text: snippet.slice(start, start + phrase.length), sourceIndex };
}

/** What the company does: a noun phrase, so it reads as a description when quoted. */
export const WHAT_THEY_DO_FACT = factFrom(
  0,
  'a freight forwarding business that operates warehouses along the eastern seaboard',
);

/** Recent news, cited to the dated source so its URL is a second distinct one. */
export const RECENT_INFO_FACT = factFrom(
  1,
  'building a shipment tracking platform for its freight customers',
);

/** What the role involves, quoted back into a technical question. */
export const ROLE_FOCUS_FACT = factFrom(
  2,
  'own the shipment tracking platform and its APIs end to end',
);

/**
 * A grounded research result with `status: 'ok'`, shaped exactly like a real one:
 * facts are verbatim slices, `recentInfo` only cites the source with a publication
 * date, and every source URL is an absolute `https://` URL.
 */
export function groundedResearch(): ResearchResult {
  return {
    company: COMPANY,
    role: ROLE,
    status: 'ok',
    whatTheyDo: [WHAT_THEY_DO_FACT],
    recentInfo: [RECENT_INFO_FACT],
    roleFocus: [ROLE_FOCUS_FACT],
    sources: SOURCES,
    queries: [
      `${COMPANY} company what they do`,
      `${COMPANY} news`,
      `${COMPANY} ${ROLE} responsibilities`,
    ],
    notes: ['Extracted 3 verbatim excerpt(s) from 3 source(s).'],
  };
}

/**
 * A no-info result: no sources, no facts, and a note that says why. Everything the
 * generator is therefore forbidden to mention — the freight business, the warehouses,
 * the tracking platform — lives only in `SOURCES`, which this result omits.
 */
export function noInfoResearch(): ResearchResult {
  return {
    company: COMPANY,
    role: ROLE,
    status: 'no_info',
    reason: 'no_results',
    whatTheyDo: [],
    recentInfo: [],
    roleFocus: [],
    sources: [],
    queries: [
      `${COMPANY} company what they do`,
      `${COMPANY} news`,
      `${COMPANY} ${ROLE} responsibilities`,
    ],
    notes: [
      `No reliable public information found for "${COMPANY}". No company or role details are included because none could be verified from search results.`,
      'Searches for this company and role returned no relevant public results.',
    ],
  };
}

/**
 * Tokens that appear ONLY in the research sources — checked against `RESUME_TEXT`, so
 * one of these turning up in a `no_info` run can only mean a company detail was
 * fabricated.
 */
export const RESEARCH_ONLY_TOKENS = [
  'forwarding',
  'warehouses',
  'eastern seaboard',
  'shipment',
  'apis',
] as const;

/** An empty resume: no bullets, no skills, nothing to quote. */
export const EMPTY_RESUME = '';
