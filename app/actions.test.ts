/**
 * WAY-124: the server action.
 *
 * The action's job is narrow — validate, generate, persist, redirect — so these
 * tests pin the boundaries: validation short-circuits before any work, the stored
 * document is a real v2 doc with no resume excerpt, and a failure anywhere in
 * generation or storage produces a generic error with no redirect.
 *
 * `@/lib/prep-docs`, `next/navigation` and `@/lib/research/search-provider` are all
 * mocked, so no test here touches the database or the network.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insertPrepDoc, redirect, search, getSearchProvider } = vi.hoisted(() => ({
  insertPrepDoc: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  search: vi.fn(),
  getSearchProvider: vi.fn(),
}));

vi.mock('@/lib/prep-docs', () => ({ insertPrepDoc }));
vi.mock('next/navigation', () => ({ redirect }));
vi.mock('@/lib/research/search-provider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/research/search-provider')>();
  return {
    ...actual,
    // The action calls this at request time; the test decides what it returns.
    getSearchProvider,
  };
});

import { generatePrepDoc } from '@/app/actions';

const TOKEN = '123e4567-e89b-42d3-a456-426614174000';
const initial = { error: null };

const COMPANY = 'Northwind Trading Company';

const RESUME = [
  'Alex Sample',
  'alex.sample@example.invalid',
  '',
  'EXPERIENCE',
  'Northwind Trading Company - Logistics Analyst',
  '- Cut warehouse dwell time by 32% by rebuilding the inbound scheduling model in Python.',
  '- Migrated 14 legacy spreadsheets into a Postgres warehouse used by the whole team.',
].join('\n');

const HITS = [
  {
    title: COMPANY,
    url: 'https://example.com/northwind',
    snippet:
      'Northwind Trading Company is a freight forwarding business that operates warehouses along the eastern seaboard.',
    publishedDate: null,
  },
];

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const valid = { resume: RESUME, role: 'Logistics Analyst', company: COMPANY };

/** The content object handed to `insertPrepDoc` on the first call. */
function insertedContent(): Record<string, unknown> {
  return insertPrepDoc.mock.calls[0][0] as Record<string, unknown>;
}

describe('generatePrepDoc', () => {
  beforeEach(() => {
    insertPrepDoc.mockReset();
    redirect.mockClear();
    search.mockReset();
    getSearchProvider.mockReset();
    search.mockResolvedValue(HITS);
    getSearchProvider.mockReturnValue({ name: 'fake', search });
    insertPrepDoc.mockResolvedValue({ id: 'x', shareToken: TOKEN });
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it.each([
    ['resume', { ...valid, resume: '' }],
    ['role', { ...valid, role: '' }],
    ['company', { ...valid, company: '   ' }],
    ['whitespace resume', { ...valid, resume: ' \n\t ' }],
  ])('errors on missing %s without inserting', async (_n, fields) => {
    const res = await generatePrepDoc(initial, form(fields));
    expect(res.error).toBeTruthy();
    expect(insertPrepDoc).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    // Validation must short-circuit before any generation work.
    expect(getSearchProvider).not.toHaveBeenCalled();
  });

  it('errors on over-length input without inserting', async () => {
    for (const fields of [
      { ...valid, resume: 'a'.repeat(20_001) },
      { ...valid, role: 'a'.repeat(201) },
      { ...valid, company: 'a'.repeat(201) },
    ]) {
      const res = await generatePrepDoc(initial, form(fields));
      expect(res.error).toBeTruthy();
    }
    expect(insertPrepDoc).not.toHaveBeenCalled();
    expect(getSearchProvider).not.toHaveBeenCalled();
  });

  it('stores a v2 doc with trimmed role and company, and redirects to the share URL', async () => {
    await expect(
      generatePrepDoc(
        initial,
        form({ resume: `  ${RESUME}  `, role: '  Logistics Analyst  ', company: `  ${COMPANY}  ` }),
      ),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(redirect).toHaveBeenCalledWith(`/doc/${TOKEN}`);

    const content = insertedContent();
    expect(content.version).toBe(2);
    expect(content.role).toBe('Logistics Analyst');
    expect(content.company).toBe(COMPANY);
    expect(typeof content.generatedAt).toBe('string');

    // The three generated structures are present and populated.
    const research = content.research as { status: string; sources: unknown[] };
    expect(research.status).toBe('ok');
    expect(research.sources.length).toBeGreaterThan(0);
    expect((content.questions as { questions: unknown[] }).questions.length).toBeGreaterThan(0);
    expect((content.talkingPoints as { sets: unknown[] }).sets.length).toBeGreaterThan(0);
  });

  it('stores no resumeExcerpt key', async () => {
    await expect(generatePrepDoc(initial, form(valid))).rejects.toThrow('NEXT_REDIRECT');

    const content = insertedContent();
    expect(content).not.toHaveProperty('resumeExcerpt');
    expect(JSON.stringify(content)).not.toContain('"resumeExcerpt"');
  });

  it('resolves the search provider at request time, once per call', async () => {
    await expect(generatePrepDoc(initial, form(valid))).rejects.toThrow('NEXT_REDIRECT');
    expect(getSearchProvider).toHaveBeenCalledTimes(1);
  });

  it('still stores a doc when no search provider is available', async () => {
    getSearchProvider.mockReturnValue(null);

    await expect(generatePrepDoc(initial, form(valid))).rejects.toThrow('NEXT_REDIRECT');

    const research = insertedContent().research as { status: string; reason: string };
    expect(research.status).toBe('no_info');
    expect(research.reason).toBe('provider_unavailable');
  });

  it('returns a generic error and does not redirect when generation fails', async () => {
    // A generation failure must be caught like a storage failure: the action never
    // lets a step's exception escape to the client.
    getSearchProvider.mockImplementation(() => {
      throw new Error('provider construction blew up with postgres://secret');
    });

    const res = await generatePrepDoc(initial, form(valid));

    expect(res.error).toBeTruthy();
    expect(res.error).not.toMatch(/postgres|secret|blew up/);
    expect(insertPrepDoc).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it('returns a generic error and does not redirect when the insert fails', async () => {
    insertPrepDoc.mockRejectedValue(new Error('connection refused postgres://secret'));

    const res = await generatePrepDoc(initial, form(valid));

    expect(res.error).toBeTruthy();
    expect(res.error).not.toMatch(/postgres|refused|secret/);
    expect(redirect).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it('never logs resume text', async () => {
    insertPrepDoc.mockRejectedValue(new Error('boom'));

    await generatePrepDoc(initial, form(valid));

    const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
    expect(logged).not.toContain('alex.sample@example.invalid');
    expect(logged).not.toContain('dwell time');
  });

  /**
   * WAY-178: React 19 resets uncontrolled fields once a `<form action>` resolves, so
   * every error return echoes the raw submitted values (for `defaultValue`) and a
   * validation error says which fields are invalid (for `aria-invalid`).
   */
  describe('WAY-178: per-field errors and echoed values', () => {
    /** Resume text must never reach console.error, on any of these paths. */
    function expectNoResumeLogged(): void {
      const logged = JSON.stringify(vi.mocked(console.error).mock.calls);
      expect(logged).not.toContain('alex.sample@example.invalid');
      expect(logged).not.toContain('dwell time');
    }

    it('echoes the raw (untrimmed) values and flags a whitespace-only role', async () => {
      const submitted = { ...valid, role: '   ' };

      const res = await generatePrepDoc(initial, form(submitted));

      expect(res.values).toEqual(submitted);
      expect(res.values?.role).toBe('   ');
      expect(res.fieldErrors).toEqual({ role: 'Role is required.' });
      expect(res.error).toBe('Please fix the highlighted fields.');
      expect(insertPrepDoc).not.toHaveBeenCalled();
      expect(getSearchProvider).not.toHaveBeenCalled();
      expectNoResumeLogged();
    });

    it('flags all three fields when all are empty', async () => {
      const submitted = { resume: '', role: '', company: '' };

      const res = await generatePrepDoc(initial, form(submitted));

      expect(res.fieldErrors).toEqual({
        resume: 'Resume is required.',
        role: 'Role is required.',
        company: 'Company is required.',
      });
      expect(Object.keys(res.fieldErrors ?? {}).sort()).toEqual(['company', 'resume', 'role']);
      expect(res.values).toEqual(submitted);
      expect(res.error).toBe('Please fix the highlighted fields.');
    });

    it('echoes empty strings for fields that were not submitted at all', async () => {
      const res = await generatePrepDoc(initial, new FormData());

      expect(res.values).toEqual({ resume: '', role: '', company: '' });
      expect(Object.keys(res.fieldErrors ?? {}).sort()).toEqual(['company', 'resume', 'role']);
    });

    it('gives the role length message for an over-length role', async () => {
      const submitted = { ...valid, role: 'a'.repeat(201) };

      const res = await generatePrepDoc(initial, form(submitted));

      expect(res.fieldErrors?.role).toBe('Role must be at most 200 characters.');
      expect(res.fieldErrors).toEqual({ role: 'Role must be at most 200 characters.' });
      expect(res.error).toBe('Please fix the highlighted fields.');
      expect(res.values).toEqual(submitted);
      expectNoResumeLogged();
    });

    it('gives the company length message for an over-length company', async () => {
      const res = await generatePrepDoc(initial, form({ ...valid, company: 'a'.repeat(201) }));

      expect(res.fieldErrors).toEqual({ company: 'Company must be at most 200 characters.' });
    });

    it('accepts exactly 200 characters of role, measured after trimming', async () => {
      await expect(
        generatePrepDoc(initial, form({ ...valid, role: `  ${'a'.repeat(200)}  ` })),
      ).rejects.toThrow('NEXT_REDIRECT');
    });

    it('gives the resume length message for an over-length resume', async () => {
      const submitted = { ...valid, resume: 'a'.repeat(20_001) };

      const res = await generatePrepDoc(initial, form(submitted));

      expect(res.fieldErrors).toEqual({
        resume:
          'Resume must be at most 20,000 characters (yours is 20,001). Shorten it and try again.',
      });
      expect(res.error).toBe('Please fix the highlighted fields.');
      expect(res.values).toEqual(submitted);
      expect(insertPrepDoc).not.toHaveBeenCalled();
    });

    it('echoes values, with no fieldErrors, when the insert fails', async () => {
      insertPrepDoc.mockRejectedValue(new Error('connection refused postgres://secret'));
      const submitted = { ...valid, role: '  Logistics Analyst  ' };

      const res = await generatePrepDoc(initial, form(submitted));

      expect(res.values).toEqual(submitted);
      expect(res.fieldErrors).toBeUndefined();
      expect(res.error).toBe('Could not generate your prep doc. Please try again.');
      expect(redirect).not.toHaveBeenCalled();
      // Storage still received the trimmed values.
      expect(insertedContent().role).toBe('Logistics Analyst');
      expect(vi.mocked(console.error).mock.calls).toEqual([
        ['generatePrepDoc: failed to generate or save prep doc'],
      ]);
      expectNoResumeLogged();
    });

    it('echoes values, with no fieldErrors, when generation fails', async () => {
      getSearchProvider.mockImplementation(() => {
        throw new Error('provider construction blew up with postgres://secret');
      });

      const res = await generatePrepDoc(initial, form(valid));

      expect(res.values).toEqual(valid);
      expect(res.fieldErrors).toBeUndefined();
      expect(res.error).toBe('Could not generate your prep doc. Please try again.');
      expect(JSON.stringify(res)).not.toMatch(/postgres|secret|blew up/);
      expectNoResumeLogged();
    });
  });
});
