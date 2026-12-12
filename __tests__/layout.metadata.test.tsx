import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

import RootLayout, { metadata, viewport } from '@/app/layout';

/**
 * Root layout (WAY-180): the site title is "Interview Prep" rather than the repo
 * slug, child routes get a `%s · Interview Prep` title, and every page has a
 * header whose brand links home and a footer.
 */

describe('root metadata', () => {
  it('uses "Interview Prep" as the default title with a template for child routes', () => {
    expect(metadata.title).toEqual({
      default: 'Interview Prep',
      template: '%s · Interview Prep',
    });
  });

  it('never uses the repo slug as a title', () => {
    expect(JSON.stringify(metadata.title)).not.toContain('interview-prep');
  });

  it('has a user-facing description', () => {
    expect(typeof metadata.description).toBe('string');
    expect(metadata.description).toMatch(/resume/i);
    expect(metadata.description).toMatch(/role/i);
    expect(metadata.description).toMatch(/company/i);
  });

  it('keeps the device-width viewport unchanged', () => {
    expect(viewport).toEqual({ width: 'device-width', initialScale: 1 });
  });
});

describe('root layout markup', () => {
  const html = renderToStaticMarkup(
    <RootLayout>
      <main className="container">
        <p>PAGE_BODY</p>
      </main>
    </RootLayout>,
  );

  it('renders a site header whose brand links home', () => {
    const header = /<header class="site-header">[\s\S]*?<\/header>/.exec(html)?.[0];
    expect(header).toBeDefined();
    expect(header).toContain('class="site-header__inner"');
    expect(header).toMatch(/<a[^>]*href="\/"[^>]*>Interview Prep<\/a>/);
    expect(header).toMatch(/<a[^>]*class="brand"/);
  });

  it('renders header, then children, then footer, without wrapping children in <main>', () => {
    const headerAt = html.indexOf('<header');
    const bodyAt = html.indexOf('PAGE_BODY');
    const footerAt = html.indexOf('<footer class="site-footer"');
    expect(headerAt).toBeGreaterThan(-1);
    expect(bodyAt).toBeGreaterThan(headerAt);
    expect(footerAt).toBeGreaterThan(bodyAt);
    // Exactly one <main>: the page's own. The layout adds none.
    expect(html.match(/<main\b/g)).toHaveLength(1);
  });

  it('sets the document language', () => {
    expect(html).toMatch(/<html lang="en"/);
  });
});
