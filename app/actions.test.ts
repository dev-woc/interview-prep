import { beforeEach, describe, expect, it, vi } from 'vitest';

const { insertPrepDoc, redirect } = vi.hoisted(() => ({
  insertPrepDoc: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock('@/lib/prep-docs', () => ({ insertPrepDoc }));
vi.mock('next/navigation', () => ({ redirect }));

import { generatePrepDoc } from '@/app/actions';

const TOKEN = '123e4567-e89b-42d3-a456-426614174000';
const initial = { error: null };

function form(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const valid = { resume: 'My resume', role: 'Engineer', company: 'Acme' };

describe('generatePrepDoc', () => {
  beforeEach(() => {
    insertPrepDoc.mockReset();
    redirect.mockClear();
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
  });

  it('errors on over-length input', async () => {
    for (const fields of [
      { ...valid, resume: 'a'.repeat(20_001) },
      { ...valid, role: 'a'.repeat(201) },
      { ...valid, company: 'a'.repeat(201) },
    ]) {
      const res = await generatePrepDoc(initial, form(fields));
      expect(res.error).toBeTruthy();
    }
    expect(insertPrepDoc).not.toHaveBeenCalled();
  });

  it('stores a truncated excerpt and redirects to the share URL', async () => {
    insertPrepDoc.mockResolvedValue({ id: 'x', shareToken: TOKEN });
    const resume = 'r'.repeat(1000);
    await expect(
      generatePrepDoc(initial, form({ resume: `  ${resume}  `, role: ' Dev ', company: ' Co ' })),
    ).rejects.toThrow('NEXT_REDIRECT');

    expect(redirect).toHaveBeenCalledWith(`/doc/${TOKEN}`);
    const content = insertPrepDoc.mock.calls[0][0];
    expect(content.resumeExcerpt).toBe('r'.repeat(500) + '…');
    expect(content.role).toBe('Dev');
    expect(content.company).toBe('Co');
  });

  it('does not append an ellipsis when the resume is short', async () => {
    insertPrepDoc.mockResolvedValue({ id: 'x', shareToken: TOKEN });
    await expect(generatePrepDoc(initial, form(valid))).rejects.toThrow('NEXT_REDIRECT');
    expect(insertPrepDoc.mock.calls[0][0].resumeExcerpt).toBe('My resume');
  });

  it('returns a generic error and does not redirect when insert fails', async () => {
    insertPrepDoc.mockRejectedValue(new Error('connection refused postgres://secret'));
    const res = await generatePrepDoc(initial, form(valid));
    expect(res.error).toBeTruthy();
    expect(res.error).not.toMatch(/postgres|refused|secret/);
    expect(redirect).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });
});
