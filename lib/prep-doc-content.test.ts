import { describe, expect, it } from 'vitest';
import { buildPlaceholderContent, isPrepDocContent } from '@/lib/prep-doc-content';

const intake = { role: 'Engineer', company: 'Acme', resumeExcerpt: 'Did things' };

describe('buildPlaceholderContent', () => {
  it('produces valid content echoing the intake', () => {
    const c = buildPlaceholderContent(intake);
    expect(isPrepDocContent(c)).toBe(true);
    expect(c).toMatchObject({ version: 1, ...intake });
    expect(c.questions.length).toBeGreaterThan(0);
    expect(c.talkingPoints.length).toBeGreaterThan(0);
  });
});

describe('isPrepDocContent', () => {
  const good = buildPlaceholderContent(intake);

  it.each([null, undefined, 'str', 42, []])('rejects %j', (v) => {
    expect(isPrepDocContent(v)).toBe(false);
  });

  it('rejects wrong version', () => {
    expect(isPrepDocContent({ ...good, version: 2 })).toBe(false);
  });

  it('rejects wrong field types', () => {
    expect(isPrepDocContent({ ...good, role: 1 })).toBe(false);
    expect(isPrepDocContent({ ...good, company: null })).toBe(false);
    expect(isPrepDocContent({ ...good, resumeExcerpt: undefined })).toBe(false);
    expect(isPrepDocContent({ ...good, questions: 'x' })).toBe(false);
    expect(isPrepDocContent({ ...good, talkingPoints: {} })).toBe(false);
  });
});
