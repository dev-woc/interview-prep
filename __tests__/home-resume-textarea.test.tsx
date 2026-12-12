/**
 * WAY-179 — the home-page resume textarea shows a live character counter and warns
 * when a paste was cut off at the generation limit.
 *
 * Tests run in node with `renderToStaticMarkup` (no jsdom), so interaction is covered
 * through the pure helpers and the warning state through the `initialTruncated` prop.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ResumeTextarea,
  formatCharCount,
  wasPasteTruncated,
} from '@/app/resume-textarea';
import { MAX_GENERATE_RESUME_CHARS, MAX_RESUME_CHARS } from '@/lib/resume/constants';

function describedByIds(html: string): string[] {
  const match = html.match(/aria-describedby="([^"]*)"/);
  expect(match).not.toBeNull();
  return match![1].split(/\s+/);
}

describe('shared generation limit', () => {
  it('is 20,000 and distinct from the extraction cap', () => {
    expect(MAX_GENERATE_RESUME_CHARS).toBe(20_000);
    expect(MAX_RESUME_CHARS).toBe(400_000);
  });
});

describe('formatCharCount', () => {
  it('formats with en-US grouping', () => {
    expect(formatCharCount(12340, 20000)).toBe('12,340 / 20,000 characters');
    expect(formatCharCount(0, 20000)).toBe('0 / 20,000 characters');
  });
});

describe('wasPasteTruncated', () => {
  it('is false for an exact fit', () => {
    expect(wasPasteTruncated(0, 0, 20_000, 20_000)).toBe(false);
    expect(wasPasteTruncated(5_000, 0, 15_000, 20_000)).toBe(false);
  });

  it('is true when one character over', () => {
    expect(wasPasteTruncated(0, 0, 20_001, 20_000)).toBe(true);
    expect(wasPasteTruncated(5_000, 0, 15_001, 20_000)).toBe(true);
  });

  it('accounts for the selection being replaced', () => {
    // 19,000 chars, 1,000 selected, pasting 2,000 -> 20,000: fits.
    expect(wasPasteTruncated(19_000, 1_000, 2_000, 20_000)).toBe(false);
    // Same paste with nothing selected -> 21,000: truncated.
    expect(wasPasteTruncated(19_000, 0, 2_000, 20_000)).toBe(true);
  });
});

describe('<ResumeTextarea />', () => {
  it('renders the limit, the counter, and a valid aria-describedby', () => {
    const html = renderToStaticMarkup(<ResumeTextarea />);
    expect(html).toContain('maxLength="20000"');
    expect(html).toMatch(/aria-describedby="[^"]*resume-count[^"]*"/);
    expect(html).toContain('id="resume-count"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('0 / 20,000');
    expect(html).toContain('id="resume"');
    expect(html).toContain('name="resume"');
    expect(html).not.toContain('role="alert"');

    // Every id referenced by aria-describedby exists in the markup.
    for (const id of describedByIds(html)) expect(html).toContain(`id="${id}"`);
  });

  it('renders the truncation warning when truncated', () => {
    const html = renderToStaticMarkup(<ResumeTextarea initialTruncated />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('id="resume-truncated-warning"');
    expect(html).toContain(
      'Your pasted resume was longer than 20,000 characters and was cut off at the limit.',
    );
    expect(html).toContain('href="/resume"');
    const ids = describedByIds(html);
    expect(ids).toEqual(['resume-count', 'resume-truncated-warning']);
    for (const id of ids) expect(html).toContain(`id="${id}"`);
  });

  it('has no logging or persistence escape hatch for the resume text', () => {
    const source = readFileSync(join(process.cwd(), 'app/resume-textarea.tsx'), 'utf8');
    expect(source).not.toMatch(/console\./);
    expect(source).not.toMatch(/localStorage|sessionStorage|indexedDB/);
    expect(source).not.toMatch(/history\.(push|replace)State|location\./);
  });

  it('the home page uses the shared component, not a hard-coded limit', () => {
    const source = readFileSync(join(process.cwd(), 'app/page.tsx'), 'utf8');
    expect(source).toContain('<ResumeTextarea');
    expect(source).toContain('htmlFor="resume"');
    expect(source).not.toContain('20000');
    expect(source).not.toContain('20_000');
  });
});
