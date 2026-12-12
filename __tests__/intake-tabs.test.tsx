/**
 * WAY-180 — the paste/upload tabs that join `/` and `/resume` into one flow.
 */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { IntakeTabs } from '@/app/intake-tabs';
import { metadata as resumeMetadata } from '@/app/resume/page';

function links(html: string): string[] {
  return [...html.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)].map((m) => m[0]);
}

function linkTo(html: string, href: string): string {
  const match = links(html).find((a) => a.includes(`href="${href}"`));
  expect(match, `a link to ${href}`).toBeDefined();
  return match!;
}

describe('IntakeTabs', () => {
  it.each(['paste', 'upload'] as const)('renders a labelled nav with two tabs (%s)', (current) => {
    const html = renderToStaticMarkup(<IntakeTabs current={current} />);
    expect(html).toMatch(/^<nav[^>]*class="tabs"/);
    expect(html).toContain('aria-label="Resume input method"');
    const all = links(html);
    expect(all).toHaveLength(2);
    for (const a of all) expect(a).toContain('class="tab"');
    expect(linkTo(html, '/')).toContain('>Paste text</a>');
    expect(linkTo(html, '/resume')).toContain('>Upload a file</a>');
  });

  it('marks only the paste tab as current on the home page', () => {
    const html = renderToStaticMarkup(<IntakeTabs current="paste" />);
    expect(linkTo(html, '/')).toContain('aria-current="page"');
    expect(linkTo(html, '/resume')).not.toContain('aria-current');
    expect([...html.matchAll(/aria-current=/g)]).toHaveLength(1);
  });

  it('marks only the upload tab as current on /resume', () => {
    const html = renderToStaticMarkup(<IntakeTabs current="upload" />);
    expect(linkTo(html, '/resume')).toContain('aria-current="page"');
    expect(linkTo(html, '/')).not.toContain('aria-current');
    expect([...html.matchAll(/aria-current=/g)]).toHaveLength(1);
  });

  it('uses no inline styles', () => {
    expect(renderToStaticMarkup(<IntakeTabs current="paste" />)).not.toMatch(/\sstyle="/);
  });
});

describe('/resume page metadata', () => {
  it('sets a page-specific title for the root title template', () => {
    expect(resumeMetadata.title).toBe('Upload your resume');
  });
});
