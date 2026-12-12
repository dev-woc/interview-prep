/**
 * WAY-124: the stored prep-doc shape gate.
 *
 * `isPrepDocContent` runs on read (`getPrepDocByToken`), so its job is to accept
 * every document this app has ever written — v1 links are permanent and must keep
 * rendering — while rejecting anything malformed before it reaches the renderer.
 */

import { describe, expect, it } from 'vitest';
import {
  isPrepDocContent,
  isPrepDocContentV1,
  isPrepDocContentV2,
} from '@/lib/prep-doc-content';
import type { PrepDocContentV1, PrepDocContentV2 } from '@/lib/prep-doc-content';

/** A minimal valid v1 doc, matching the shape the scaffold wrote. */
const v1: PrepDocContentV1 = {
  version: 1,
  role: 'Engineer',
  company: 'Acme',
  resumeExcerpt: 'Built things',
  companyResearch: 'Acme makes anvils',
  questions: ['Why Acme?'],
  talkingPoints: ['Shipped X'],
};

/** A minimal valid v2 doc. Only the fields the gate checks need to be real. */
const v2: PrepDocContentV2 = {
  version: 2,
  role: 'Engineer',
  company: 'Acme',
  generatedAt: '2026-12-12T00:00:00.000Z',
  research: {
    company: 'Acme',
    role: 'Engineer',
    status: 'ok',
    whatTheyDo: [{ text: 'Acme makes anvils', sourceIndex: 0 }],
    recentInfo: [],
    roleFocus: [],
    sources: [
      {
        title: 'Acme',
        url: 'https://example.com/acme',
        snippet: 'Acme makes anvils',
        publishedDate: null,
      },
    ],
    queries: ['Acme company what they do'],
    notes: ['Extracted 1 verbatim excerpt(s) from 1 source(s).'],
  },
  questions: {
    company: 'Acme',
    role: 'Engineer',
    questions: [{ category: 'behavioral', text: 'Tell me about yourself.', grounding: [] }],
    notes: [],
  },
  talkingPoints: {
    sets: [{ questionIndex: 0, category: 'behavioral', format: 'star', points: [] }],
    notes: [],
  },
};

/** A copy of `value` with `key` removed — used to build malformed docs. */
function without(value: object, key: string): Record<string, unknown> {
  const copy = { ...(value as Record<string, unknown>) };
  delete copy[key];
  return copy;
}

describe('isPrepDocContent', () => {
  it.each([null, undefined, 'str', 42, [], true])('rejects the non-object %j', (value) => {
    expect(isPrepDocContent(value)).toBe(false);
  });

  it('rejects an object with no version', () => {
    expect(isPrepDocContent({ role: 'Engineer' })).toBe(false);
  });

  it('accepts a v1 doc', () => {
    expect(isPrepDocContent(v1)).toBe(true);
    expect(isPrepDocContentV1(v1)).toBe(true);
  });

  it('accepts a v2 doc', () => {
    expect(isPrepDocContent(v2)).toBe(true);
    expect(isPrepDocContentV2(v2)).toBe(true);
  });

  it('rejects a version it has never written', () => {
    expect(isPrepDocContent({ ...v2, version: 3 })).toBe(false);
    expect(isPrepDocContent({ ...v1, version: 0 })).toBe(false);
  });

  it('does not confuse the two versions', () => {
    // A v1 doc has no research/questions objects, so it is not a v2 doc, and a v2
    // doc has no resumeExcerpt, so it is not a v1 doc. Each gate is exact.
    expect(isPrepDocContentV2(v1)).toBe(false);
    expect(isPrepDocContentV1(v2)).toBe(false);
  });
});

describe('isPrepDocContentV1', () => {
  it('rejects wrong field types', () => {
    expect(isPrepDocContentV1({ ...v1, role: 1 })).toBe(false);
    expect(isPrepDocContentV1({ ...v1, company: null })).toBe(false);
    expect(isPrepDocContentV1({ ...v1, resumeExcerpt: undefined })).toBe(false);
    expect(isPrepDocContentV1({ ...v1, questions: 'x' })).toBe(false);
    expect(isPrepDocContentV1({ ...v1, talkingPoints: {} })).toBe(false);
  });
});

describe('isPrepDocContentV2', () => {
  it.each([null, undefined, 'str', 42, []])('rejects the non-object %j', (value) => {
    expect(isPrepDocContentV2(value)).toBe(false);
  });

  it('rejects a v2 doc missing research.sources', () => {
    expect(isPrepDocContentV2({ ...v2, research: without(v2.research, 'sources') })).toBe(false);
  });

  it('rejects a v2 doc whose research.sources is not an array', () => {
    expect(isPrepDocContentV2({ ...v2, research: { ...v2.research, sources: 'x' } })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, research: { ...v2.research, sources: {} } })).toBe(false);
  });

  it('rejects a v2 doc missing research.notes', () => {
    expect(isPrepDocContentV2({ ...v2, research: without(v2.research, 'notes') })).toBe(false);
  });

  it('rejects a v2 doc whose research.status is not a string', () => {
    expect(isPrepDocContentV2({ ...v2, research: { ...v2.research, status: 200 } })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, research: { ...v2.research, status: undefined } })).toBe(
      false,
    );
  });

  it('rejects a v2 doc whose research is missing or not an object', () => {
    expect(isPrepDocContentV2(without(v2, 'research'))).toBe(false);
    expect(isPrepDocContentV2({ ...v2, research: null })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, research: [] })).toBe(false);
  });

  it('rejects a v2 doc whose questions.questions is missing or not an array', () => {
    expect(isPrepDocContentV2({ ...v2, questions: { company: 'Acme' } })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, questions: { ...v2.questions, questions: 'x' } })).toBe(
      false,
    );
    expect(isPrepDocContentV2({ ...v2, questions: null })).toBe(false);
  });

  it('rejects a v2 doc whose talkingPoints.sets is missing or not an array', () => {
    expect(isPrepDocContentV2({ ...v2, talkingPoints: { notes: [] } })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, talkingPoints: { ...v2.talkingPoints, sets: {} } })).toBe(
      false,
    );
    expect(isPrepDocContentV2({ ...v2, talkingPoints: undefined })).toBe(false);
  });

  it('rejects wrong scalar field types', () => {
    expect(isPrepDocContentV2({ ...v2, role: 1 })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, company: null })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, generatedAt: 20261212 })).toBe(false);
    expect(isPrepDocContentV2({ ...v2, generatedAt: undefined })).toBe(false);
  });

  it('accepts an empty-but-well-formed document', () => {
    // A no_info run is a legitimate document: no sources, no questions, no sets.
    // It must render (with its notes), not be rejected as malformed.
    const empty = {
      ...v2,
      research: {
        ...v2.research,
        status: 'no_info',
        reason: 'provider_unavailable',
        sources: [],
        whatTheyDo: [],
        notes: ['No search provider is configured, so no search could be performed.'],
      },
      questions: { ...v2.questions, questions: [] },
      talkingPoints: { sets: [], notes: [] },
    };
    expect(isPrepDocContentV2(empty)).toBe(true);
    expect(isPrepDocContent(empty)).toBe(true);
  });
});
