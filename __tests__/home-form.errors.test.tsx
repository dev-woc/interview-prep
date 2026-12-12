/**
 * WAY-178 — the home form after a server error.
 *
 * `useActionState` is mocked to return an error state, so one static render shows
 * the form exactly as React 19 re-renders it after the action fails. React's
 * automatic post-action form reset restores each field to its `defaultValue`, so
 * echoing `state.values` into `defaultValue` is what keeps the user's input.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { useActionState } from 'react';
import Home from '@/app/page';

vi.mock('@/app/actions', () => ({ generatePrepDoc: vi.fn() }));
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useActionState: vi.fn(),
}));

const errorState = {
  error: 'Could not generate your prep doc. Please try again.',
  values: { resume: 'My pasted resume', role: '  ', company: 'Acme' },
  fieldErrors: { role: 'Role is required.' },
};

function tagWithId(html: string, tag: string, id: string): string {
  const match = html.match(new RegExp(`<${tag}[^>]*\\bid="${id}"[^>]*>`));
  expect(match, `<${tag} id="${id}">`).not.toBeNull();
  return match![0];
}

describe('Home form — server error state', () => {
  beforeEach(() => {
    vi.mocked(useActionState).mockReturnValue([errorState, vi.fn(), false] as never);
  });

  it('echoes the submitted values back into the fields', () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toMatch(/<textarea[^>]*id="resume"[^>]*>My pasted resume<\/textarea>/);
    expect(tagWithId(html, 'input', 'role')).toContain('value="  "');
    expect(tagWithId(html, 'input', 'company')).toContain('value="Acme"');
  });

  it('marks the rejected field invalid and links it to its message', () => {
    const html = renderToStaticMarkup(<Home />);
    const role = tagWithId(html, 'input', 'role');
    expect(role).toContain('aria-invalid="true"');
    expect(role).toContain('aria-describedby="role-error"');
    expect(html).toMatch(/<p[^>]*id="role-error"[^>]*>Role is required\.<\/p>/);
  });

  it('leaves valid fields unmarked', () => {
    const html = renderToStaticMarkup(<Home />);
    const company = tagWithId(html, 'input', 'company');
    expect(company).not.toContain('aria-invalid');
    expect(company).not.toContain('aria-describedby');
    expect(html).not.toContain('id="company-error"');
    expect(tagWithId(html, 'textarea', 'resume')).not.toContain('aria-invalid');
  });

  it('shows the styled form-level alert with an icon and an "Error:" label', () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain('role="alert"');
    expect(html).toMatch(/<p class="form-alert">/);
    expect(html).toContain('<strong>Error:</strong>');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('Could not generate your prep doc. Please try again.');
  });

  it('keeps the existing constraints and mobile styles', () => {
    const html = renderToStaticMarkup(<Home />);
    expect(tagWithId(html, 'textarea', 'resume')).toContain('maxLength="20000"');
    for (const id of ['role', 'company']) {
      const input = tagWithId(html, 'input', id);
      expect(input).toContain('required');
      expect(input).toContain('type="text"');
      expect(input).toContain('maxLength="200"');
      // Full width + border-box come from `.control` in app/globals.css (WAY-180).
      expect(input).toContain('class="control"');
    }
    // 44px tap target comes from `.btn` in app/globals.css (WAY-180).
    expect(html).toMatch(/<button[^>]*class="btn btn--primary"/);
  });
});

describe('Home form — initial state', () => {
  it('renders an empty, always-mounted alert region and no field errors', () => {
    vi.mocked(useActionState).mockReturnValue([{ error: null }, vi.fn(), false] as never);
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain('<div role="alert" class="form-alert-region"></div>');
    expect(html).not.toContain('aria-invalid');
    expect(html).not.toContain('field-error');
    expect(html).toMatch(/<textarea[^>]*id="resume"[^>]*><\/textarea>/);
  });
});
