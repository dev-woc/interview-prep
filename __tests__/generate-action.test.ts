import { describe, it, expect, vi, beforeEach } from 'vitest';

const { insertPrepDoc, redirect } = vi.hoisted(() => ({
  insertPrepDoc: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error('NEXT_REDIRECT:' + url);
  }),
}));

vi.mock('@/lib/prep-docs', () => ({ insertPrepDoc }));
vi.mock('next/navigation', () => ({ redirect }));

import { generatePrepDoc } from '@/app/actions';

const RESUME = 'Test resume text';
const prev = { error: null };

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}
const valid = { resume: RESUME, role: 'Test Role', company: 'Test Co' };

beforeEach(() => {
  vi.clearAllMocks();
});

describe('generatePrepDoc', () => {
  it('inserts and redirects on valid input', async () => {
    const token = crypto.randomUUID();
    insertPrepDoc.mockResolvedValue({ shareToken: token });

    await expect(generatePrepDoc(prev, form(valid))).rejects.toThrow('NEXT_REDIRECT:/doc/' + token);

    expect(insertPrepDoc).toHaveBeenCalledTimes(1);
    const content = insertPrepDoc.mock.calls[0][0];
    expect(content.intake.role).toBe('Test Role');
    expect(content.intake.company).toBe('Test Co');
    expect(redirect).toHaveBeenCalledWith('/doc/' + token);
  });

  it.each(['resume', 'role', 'company'])('rejects missing or blank %s', async (field) => {
    const missing = Object.fromEntries(Object.entries(valid).filter(([k]) => k !== field));
    for (const fields of [missing, { ...valid, [field]: '   ' }]) {
      const result = await generatePrepDoc(prev, form(fields));
      expect(result).toEqual({ error: 'Resume, role, and company are all required.' });
    }
    expect(insertPrepDoc).not.toHaveBeenCalled();
  });

  it.each([
    ['resume', 20_001],
    ['role', 201],
    ['company', 201],
  ])('rejects over-long %s', async (field, len) => {
    const result = await generatePrepDoc(prev, form({ ...valid, [field]: 'x'.repeat(len) }));
    expect(result.error).toBeTruthy();
    expect(insertPrepDoc).not.toHaveBeenCalled();
  });

  it('returns a save error without logging sensitive data when insert fails', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    insertPrepDoc.mockRejectedValue(new Error('db down'));

    const result = await generatePrepDoc(prev, form(valid));

    expect(result).toEqual({ error: 'Could not save your prep doc. Please try again.' });
    expect(redirect).not.toHaveBeenCalled();
    expect(JSON.stringify(spy.mock.calls)).not.toContain(RESUME);
    spy.mockRestore();
  });
});
