import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { PrepDocView } from '@/components/PrepDocView';
import type { PrepDocRow } from '@/lib/prep-docs';

function makeDoc(over: Record<string, unknown> = {}): PrepDocRow {
  return {
    id: '1',
    shareToken: 't',
    createdAt: new Date('2026-03-04T10:00:00Z'),
    content: {
      version: 1,
      role: 'Engineer',
      company: 'Acme',
      resumeExcerpt: 'Built things',
      companyResearch: 'Acme makes anvils',
      questions: ['Why Acme?', 'Tell me about yourself'],
      talkingPoints: ['Shipped X', 'Led Y'],
      ...over,
    },
  } as PrepDocRow;
}

describe('PrepDocView', () => {
  it('renders heading, date, questions and talking points', () => {
    const html = renderToStaticMarkup(<PrepDocView doc={makeDoc()} />);
    expect(html).toContain('Interview prep: Engineer at Acme');
    expect(html).toContain('2026-03-04');
    expect(html).toContain('<ol>');
    expect(html).toContain('<li>Why Acme?</li>');
    expect(html).toContain('<ul>');
    expect(html).toContain('<li>Shipped X</li>');
    expect(html).toContain('Acme makes anvils');
    expect(html).toContain('Anyone with the link');
  });

  it('escapes HTML in content', () => {
    const html = renderToStaticMarkup(
      <PrepDocView
        doc={makeDoc({ role: '<script>alert(1)</script>', questions: ['<img src=x>'] })}
      />,
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&lt;img src=x&gt;');
  });

  it('tolerates missing companyResearch', () => {
    const html = renderToStaticMarkup(
      <PrepDocView doc={makeDoc({ companyResearch: undefined })} />,
    );
    expect(html).toContain('No company research available.');
  });
});
