import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/app/actions', () => ({
  generatePrepDoc: vi.fn(),
}));

import Home from '@/app/page';

describe('smoke', () => {
  it('renders the home page heading and intake form', () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain('interview-prep');
    expect(html).toContain('name="resume"');
    expect(html).toContain('name="role"');
    expect(html).toContain('name="company"');
  });
});
