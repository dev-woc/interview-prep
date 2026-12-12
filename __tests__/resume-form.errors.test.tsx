/**
 * WAY-178 — the `/resume` "Generate a prep doc" sub-form after a server error.
 *
 * `useActionState` is mocked to return an error state, so one static render shows
 * `GenerateFromResume` exactly as React 19 re-renders it after the action fails.
 * The resume itself stays the hidden input carrying the extracted text; only role
 * and company are echoed from `state.values`.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { useActionState } from 'react';
import { GenerateFromResume } from '@/app/resume/resume-form';

vi.mock('@/app/actions', () => ({ generatePrepDoc: vi.fn() }));
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useActionState: vi.fn(),
}));

const RESUME_TEXT = 'Extracted resume text';

const errorState = {
  error: 'Could not generate your prep doc. Please try again.',
  values: { resume: 'My pasted resume', role: '  ', company: 'Acme' },
  fieldErrors: { role: 'Role is required.' } as Record<string, string>,
};

function render(): string {
  return renderToStaticMarkup(<GenerateFromResume resumeText={RESUME_TEXT} />);
}

function inputWithId(html: string, id: string): string {
  const match = html.match(new RegExp(`<input[^>]*\\bid="${id}"[^>]*>`));
  expect(match, `<input id="${id}">`).not.toBeNull();
  return match![0];
}

describe('GenerateFromResume — server error state', () => {
  beforeEach(() => {
    vi.mocked(useActionState).mockReturnValue([errorState, vi.fn(), false] as never);
  });

  it('echoes role and company, and keeps the extracted text as the hidden resume', () => {
    const html = render();
    expect(inputWithId(html, 'generate-role')).toContain('value="  "');
    expect(inputWithId(html, 'generate-company')).toContain('value="Acme"');
    const hidden = html.match(/<input[^>]*type="hidden"[^>]*>/);
    expect(hidden![0]).toContain('name="resume"');
    expect(hidden![0]).toContain(`value="${RESUME_TEXT}"`);
    // `values.resume` is ignored here: the extracted text is the source of truth.
    expect(html).not.toContain('My pasted resume');
  });

  it('marks the rejected field invalid and links it to its message', () => {
    const html = render();
    const role = inputWithId(html, 'generate-role');
    expect(role).toContain('aria-invalid="true"');
    expect(role).toContain('aria-describedby="generate-role-error"');
    expect(html).toMatch(/<p[^>]*id="generate-role-error"[^>]*>Role is required\.<\/p>/);
  });

  it('leaves valid fields unmarked', () => {
    const html = render();
    const company = inputWithId(html, 'generate-company');
    expect(company).not.toContain('aria-invalid');
    expect(company).not.toContain('aria-describedby');
    expect(html).not.toContain('id="generate-company-error"');
  });

  it('shows the styled form-level alert above the submit button', () => {
    const html = render();
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<p class="form-alert">/);
    expect(html).toContain('<strong>Error:</strong>');
    expect(html).toContain('Could not generate your prep doc. Please try again.');
    expect(html.indexOf('form-alert')).toBeLessThan(html.indexOf('<button'));
  });

  it('surfaces a resume field error through the alert, since it has no visible field', () => {
    vi.mocked(useActionState).mockReturnValue([
      { error: null, fieldErrors: { resume: 'Resume is required.' } },
      vi.fn(),
      false,
    ] as never);
    const html = render();
    expect(html).toMatch(/<p class="form-alert">[\s\S]*Resume is required\./);
    expect(html).not.toContain('aria-invalid');
  });
});
