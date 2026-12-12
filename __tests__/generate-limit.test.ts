/**
 * WAY-179 — the generation limit has one source of truth.
 *
 * `generatePrepDoc` must reject an over-limit resume with a human-readable message,
 * before any DB or network call, and `app/actions.ts` must take the limit from
 * `lib/resume/constants.ts` instead of hard-coding it.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fakes = vi.hoisted(() => ({
  getPool: vi.fn(() => {
    throw new Error('DB must not be touched');
  }),
  buildPrepDocContent: vi.fn(async () => {
    throw new Error('pipeline must not run');
  }),
  getSearchProvider: vi.fn(() => {
    throw new Error('search provider must not be resolved');
  }),
  redirect: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ getPool: fakes.getPool }));
vi.mock('@/lib/prep-pipeline', () => ({ buildPrepDocContent: fakes.buildPrepDocContent }));
vi.mock('@/lib/research/search-provider', () => ({
  getSearchProvider: fakes.getSearchProvider,
}));
vi.mock('next/navigation', () => ({ redirect: fakes.redirect }));

import { generatePrepDoc } from '@/app/actions';
import { MAX_GENERATE_RESUME_CHARS } from '@/lib/resume/constants';

function formWith(resume: string): FormData {
  const fd = new FormData();
  fd.set('resume', resume);
  fd.set('role', 'Backend Engineer');
  fd.set('company', 'Example Corp');
  return fd;
}

describe('generatePrepDoc resume limit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects a 20,001-character resume with a readable error and no side effects', async () => {
    const fd = formWith('a'.repeat(20_001));
    const result = await generatePrepDoc({ error: null }, fd);

    expect(result.error).toBeTruthy();
    // WAY-178 merge: the specific length message is the resume's field error.
    expect(result.fieldErrors?.resume).toContain('20,000');
    expect(result.fieldErrors?.resume).toContain('20,001');
    expect(fakes.getPool).not.toHaveBeenCalled();
    expect(fakes.buildPrepDocContent).not.toHaveBeenCalled();
    expect(fakes.getSearchProvider).not.toHaveBeenCalled();
    expect(fakes.redirect).not.toHaveBeenCalled();
  });

  it('checks the length after trimming', async () => {
    const fd = formWith(`   ${'a'.repeat(MAX_GENERATE_RESUME_CHARS)}   `);
    const result = await generatePrepDoc({ error: null }, fd);
    // Within the limit once trimmed, so validation passes and it reaches the
    // (failing) pipeline, which surfaces only the fixed message.
    expect(result.error).toBe('Could not generate your prep doc. Please try again.');
  });

  it('app/actions.ts uses the shared constant rather than a hard-coded limit', () => {
    const source = readFileSync(join(process.cwd(), 'app/actions.ts'), 'utf8');
    expect(source).not.toContain('20_000');
    expect(source).not.toContain('20000');
    expect(source).toContain('MAX_GENERATE_RESUME_CHARS');
  });
});
