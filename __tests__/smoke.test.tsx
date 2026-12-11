import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Home from '@/app/page';

describe('smoke', () => {
  it('renders the home page heading', () => {
    const html = renderToStaticMarkup(<Home />);
    expect(html).toContain('interview-prep');
  });
});
