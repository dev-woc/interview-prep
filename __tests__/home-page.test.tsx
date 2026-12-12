/**
 * WAY-180 — the home page reads as a product, not a dev tool.
 *
 * `renderToStaticMarkup` renders the initial state (no error, not pending), which is
 * enough to check the hero, the tabs, the form markup and the note.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Home from '@/app/page';

function render(): string {
  return renderToStaticMarkup(<Home />);
}

function tag(html: string, pattern: RegExp, what: string): string {
  const match = html.match(pattern);
  expect(match, what).not.toBeNull();
  return match![0];
}

describe('home page (/)', () => {
  it('has a product h1, not the repo slug', () => {
    const html = render();
    const h1 = tag(html, /<h1[^>]*>([\s\S]*?)<\/h1>/, 'an h1');
    expect(h1).toContain('class="hero__title"');
    expect(h1).toContain('>Interview Prep</h1>');
    expect(html).not.toContain('interview-prep<');
  });

  it('explains the value in a hero with three steps', () => {
    const html = render();
    const hero = tag(html, /<section class="hero">[\s\S]*?<\/section>/, 'the hero');
    expect(hero).toContain('class="hero__lead"');
    const steps = tag(hero, /<ol class="steps">[\s\S]*?<\/ol>/, 'the steps list');
    expect([...steps.matchAll(/<li>/g)]).toHaveLength(3);
    expect(steps).toContain('Paste your resume');
    expect(steps).toContain('Enter the role and company');
    expect(steps).toContain('Get a shareable prep doc');
  });

  it('shows the paste/upload tabs with the paste tab current', () => {
    const html = render();
    const nav = tag(html, /<nav[^>]*class="tabs"[\s\S]*?<\/nav>/, 'the tabs nav');
    expect(nav).toContain('aria-label="Resume input method"');
    expect(tag(nav, /<a[^>]*href="\/"[^>]*>/, 'the paste tab')).toContain('aria-current="page"');
    expect(tag(nav, /<a[^>]*href="\/resume"[^>]*>/, 'the upload tab')).not.toContain(
      'aria-current',
    );
  });

  it('wraps the form in a card and uses the shared control classes', () => {
    const html = render();
    expect(html).toMatch(/<form[^>]*class="card"/);
    const textarea = tag(html, /<textarea[^>]*>/, 'the resume textarea');
    expect(textarea).toContain('class="control"');
    expect(textarea).toContain('id="resume"');
    expect(textarea).toContain('maxLength="20000"');
    expect(textarea).toContain('placeholder="Paste the plain text of your resume here…"');
    for (const field of ['role', 'company']) {
      const input = tag(html, new RegExp(`<input[^>]*id="${field}"[^>]*>`), `#${field}`);
      expect(input).toContain('class="control"');
      expect(input).toContain(`name="${field}"`);
      expect(input).toContain('required');
      expect(input).toContain('maxLength="200"');
    }
    expect(html).toContain('placeholder="e.g. Senior Frontend Engineer"');
    expect(html).toContain('placeholder="e.g. Acme Inc."');
    expect([...html.matchAll(/<label[^>]*class="label"/g)]).toHaveLength(3);
  });

  it('has a primary submit button and an always-mounted alert region', () => {
    const html = render();
    const button = tag(html, /<button[^>]*type="submit"[^>]*>[\s\S]*?<\/button>/, 'submit');
    expect(button).toContain('class="btn btn--primary"');
    expect(button).toContain('Generate prep doc');
    expect(html).toContain('<div role="alert" class="form-alert-region"></div>');
  });

  it('has no inline styles', () => {
    expect(render()).not.toMatch(/\sstyle="/);
  });

  it('moves the sourcing and sharing detail into a note outside the hero', () => {
    const html = render();
    const note = tag(html, /<p class="note">[\s\S]*?<\/p>/, 'the note');
    expect(note).toContain('Wikipedia');
    expect(note).toContain('share link');
    const hero = tag(html, /<section class="hero">[\s\S]*?<\/section>/, 'the hero');
    expect(hero).not.toContain('Wikipedia');
    expect(html.indexOf('class="note"')).toBeGreaterThan(html.indexOf('</form>'));
  });
});
