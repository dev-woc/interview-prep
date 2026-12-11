import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/lib/prep-docs', () => ({ getPrepDocByToken: vi.fn() }));
vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND_TEST');
  }),
}));

import Page from '@/app/doc/[token]/page';
import { PrepDocView } from '@/components/PrepDocView';
import { getPrepDocByToken } from '@/lib/prep-docs';
import { buildPlaceholderContent } from '@/lib/prep-doc-content';

const mockGet = vi.mocked(getPrepDocByToken);

function makeDoc(role = 'Test Role', company = 'Test Co') {
  return {
    role,
    company,
    content: buildPlaceholderContent({ resume: 'Test resume text', role, company }),
    createdAt: new Date('2026-01-02T03:04:05Z'),
  };
}

describe('share-link page', () => {
  beforeEach(() => {
    mockGet.mockReset();
  });

  it('renders a found doc and looks it up by token', async () => {
    const token = crypto.randomUUID();
    const doc = makeDoc();
    mockGet.mockResolvedValue(doc as never);
    const el = await Page({ params: Promise.resolve({ token }) } as any); // eslint-disable-line @typescript-eslint/no-explicit-any
    const html = renderToStaticMarkup(el);
    expect(mockGet).toHaveBeenCalledWith(token);
    expect(html).toContain('Test Role');
    expect(html).toContain('Test Co');
    expect(html).toContain(doc.content.questions[0].question.replace(/&/g, '&amp;').replace(/'/g, '&#x27;'));
    expect(html).toContain('Placeholder content');
    expect(html).toContain('2026-01-02');
  });

  it('calls notFound when the token is unknown', async () => {
    mockGet.mockResolvedValue(null as never);
    await expect(
      Page({ params: Promise.resolve({ token: crypto.randomUUID() }) } as any), // eslint-disable-line @typescript-eslint/no-explicit-any
    ).rejects.toThrow('NEXT_NOT_FOUND_TEST');
  });

  it('calls notFound for a malformed token', async () => {
    mockGet.mockResolvedValue(null as never);
    await expect(
      Page({ params: Promise.resolve({ token: '../not a token!' }) } as any), // eslint-disable-line @typescript-eslint/no-explicit-any
    ).rejects.toThrow('NEXT_NOT_FOUND_TEST');
    expect(mockGet).toHaveBeenCalledWith('../not a token!');
  });

  it('escapes HTML in doc fields', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeDoc('<script>alert(1)</script>') as never} />,
    );
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });
});
