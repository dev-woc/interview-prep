/**
 * WAY-179 — `/resume` over the generate limit.
 *
 * Extraction accepts up to `MAX_RESUME_CHARS` (400,000) characters, but the generate
 * action rejects anything that trims to more than `MAX_GENERATE_RESUME_CHARS`. Before
 * this fix the over-limit text rode along in a hidden input and generate failed with
 * an error the user could not act on. Now `GenerateFromResume` swaps the hidden input
 * for an editable textarea, warns, counts, and disables the generate controls until
 * the draft fits.
 *
 * `renderToStaticMarkup` renders the initial state only, so every case here is driven
 * by the `resumeText` prop. All fixtures are synthetic: no real personal data.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GenerateFromResume } from '@/app/resume/resume-form';

const FORM_FILE = 'app/resume/resume-form.tsx';

/** A synthetic resume of exactly `length` characters, with no edge whitespace. */
function syntheticResume(length: number): string {
  const lines = ['Sample Person', 'sample.person@example.invalid', '', 'EXPERIENCE'];
  let text = lines.join('\n');
  for (let n = 1; text.length < length; n += 1) {
    text += `\n- Built thing number ${n}.`;
  }
  text = text.slice(0, length);
  // Never end on whitespace, so `trim()` leaves the length untouched.
  return text.replace(/\s$/, 'x');
}

function render(resumeText: string): string {
  return renderToStaticMarkup(<GenerateFromResume resumeText={resumeText} />);
}

/** The markup between the first `<fieldset` and its `</fieldset>`. */
function fieldsetOf(html: string): string {
  const start = html.indexOf('<fieldset');
  const end = html.indexOf('</fieldset>');
  expect(start, 'a <fieldset> exists').toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return html.slice(start, end);
}

describe('fixtures', () => {
  it('builds resumes of the exact lengths under test', () => {
    for (const length of [20_000, 20_001, 26_249]) {
      const text = syntheticResume(length);
      expect(text.length).toBe(length);
      expect(text.trim().length).toBe(length);
    }
  });
});

describe('GenerateFromResume — over the limit (26,249 characters)', () => {
  const html = render(syntheticResume(26_249));

  it('warns with the actual size and the limit', () => {
    const warning = html.match(/<p[^>]*id="resume-limit-warning"[^>]*>([^<]*)/);
    expect(warning, 'a warning element').not.toBeNull();
    expect(warning![0]).toMatch(/role="(status|alert)"/);
    expect(warning![1]).toContain('26,249');
    expect(warning![1]).toContain('20,000');
  });

  it('keeps the warning separate from the action-error alert', () => {
    // The action-error region is still its own always-mounted node.
    expect(html).toMatch(/<div role="alert" class="form-alert-region"><\/div>/);
  });

  it('renders an editable, untruncated textarea named "resume"', () => {
    const textarea = html.match(/<textarea[^>]*>/);
    expect(textarea, 'a textarea').not.toBeNull();
    const tag = textarea![0];
    expect(tag).toContain('name="resume"');
    expect(tag).not.toMatch(/readonly/i);
    expect(tag).not.toMatch(/maxlength/i);
    expect(tag).toContain('aria-invalid="true"');
    // Full width + border-box now come from `.control` in app/globals.css (WAY-180).
    expect(tag).toContain('class="control"');
    // Labelled, so it is usable without seeing the layout.
    expect(html).toMatch(/<label[^>]*for="generate-resume"/);
    // The full text is carried, not a truncated copy.
    expect(html).toContain('Built thing number 1.');
  });

  it('does not also send a hidden "resume" input', () => {
    expect(html).not.toMatch(/<input[^>]*type="hidden"[^>]*name="resume"/);
    expect(html).not.toMatch(/<input[^>]*name="resume"[^>]*type="hidden"/);
    expect([...html.matchAll(/name="resume"/g)]).toHaveLength(1);
  });

  it('puts the textarea inside the generate form', () => {
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form).toContain('<textarea');
  });

  it('disables role, company and submit inside one fieldset', () => {
    expect(html).toMatch(/<fieldset[^>]*\bdisabled\b/);
    const fieldset = fieldsetOf(html);
    expect(fieldset).toContain('name="role"');
    expect(fieldset).toContain('name="company"');
    expect(fieldset).toMatch(/<button[^>]*type="submit"/);
    // The textarea must stay outside it, or the user could not edit it.
    expect(fieldset).not.toContain('<textarea');
  });

  it('explains why generate is disabled, tied to the button', () => {
    const button = html.match(/<button[^>]*>/)![0];
    const describedBy = button.match(/aria-describedby="([^"]+)"/);
    expect(describedBy).not.toBeNull();
    expect(html).toContain(`id="${describedBy![1]}"`);
    expect(html).toContain('Generate is disabled until the resume is 20,000 characters or fewer.');
  });

  it('points aria-describedby only at ids that exist', () => {
    const tag = html.match(/<textarea[^>]*>/)![0];
    const describedBy = tag.match(/aria-describedby="([^"]+)"/);
    expect(describedBy, 'textarea has aria-describedby').not.toBeNull();
    const ids = describedBy![1].split(/\s+/);
    expect(ids).toEqual(expect.arrayContaining(['resume-limit-warning', 'generate-resume-count']));
    for (const id of ids) {
      expect(html, `id="${id}" exists`).toContain(`id="${id}"`);
    }
  });

  it('shows a polite live counter of 26,249 / 20,000', () => {
    const counter = html.match(/<p[^>]*id="generate-resume-count"[^>]*>([^<]*)<\/p>/);
    expect(counter, 'a counter element').not.toBeNull();
    expect(counter![0]).toContain('aria-live="polite"');
    expect(counter![1]).toContain('26,249 / 20,000');
  });

  it('keeps the role/company field guarantees', () => {
    for (const field of ['role', 'company']) {
      const input = html.match(new RegExp(`<input[^>]*name="${field}"[^>]*>`))![0];
      expect(input).toContain('required');
      expect(input).toContain('type="text"');
      expect(input).toContain('maxLength="200"');
    }
  });
});

describe('GenerateFromResume — at and just over the boundary', () => {
  it('exactly 20,000 characters uses the hidden input, no warning, no disabled fieldset', () => {
    const html = render(syntheticResume(20_000));
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="resume"/);
    expect(html).not.toContain('<textarea');
    expect(html).not.toContain('resume-limit-warning');
    expect(html).not.toMatch(/<fieldset[^>]*\bdisabled\b/);
  });

  it('20,001 characters shows the warning and disables generate', () => {
    const html = render(syntheticResume(20_001));
    expect(html).toContain('id="resume-limit-warning"');
    expect(html).toContain('20,001');
    expect(html).toMatch(/<fieldset[^>]*\bdisabled\b/);
  });

  it('whitespace padding that trims to the limit is not over', () => {
    const padded = `   \n\n${syntheticResume(20_000)}\n\n${' '.repeat(5_000)}\t\n`;
    expect(padded.length).toBeGreaterThan(20_000);
    const html = render(padded);
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="resume"/);
    expect(html).not.toContain('resume-limit-warning');
    expect(html).not.toMatch(/<fieldset[^>]*\bdisabled\b/);
  });
});

describe('resume-form.tsx — the limit comes from the shared constant', () => {
  const source = readFileSync(join(process.cwd(), FORM_FILE), 'utf8');

  it('imports MAX_GENERATE_RESUME_CHARS from the resume constants', () => {
    expect(source).toMatch(
      /import\s*\{[^}]*\bMAX_GENERATE_RESUME_CHARS\b[^}]*\}\s*from\s*'@\/lib\/resume\/constants'/,
    );
  });

  it('has no hard-coded copy of the limit', () => {
    expect(source).not.toContain('20000');
    expect(source).not.toContain('20_000');
  });
});
