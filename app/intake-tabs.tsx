/**
 * The two ways to hand over a resume — paste it on `/`, or upload a file on
 * `/resume` — presented as two tabs of one flow rather than as a link to an
 * internal-sounding route.
 *
 * Server-compatible: no state, no hooks, no browser APIs. The active tab is
 * marked with `aria-current="page"` (styled by `.tab[aria-current="page"]` in
 * `app/globals.css`), so the current page is announced, not just coloured.
 * Nothing is carried between the tabs: no web storage, no URL parameters.
 */

import Link from 'next/link';

export type IntakeMethod = 'paste' | 'upload';

const TABS: ReadonlyArray<{ method: IntakeMethod; href: string; label: string }> = [
  { method: 'paste', href: '/', label: 'Paste text' },
  { method: 'upload', href: '/resume', label: 'Upload a file' },
];

export function IntakeTabs({ current }: { current: IntakeMethod }) {
  return (
    <nav className="tabs" aria-label="Resume input method">
      {TABS.map((tab) => (
        <Link
          key={tab.method}
          href={tab.href}
          className="tab"
          aria-current={tab.method === current ? 'page' : undefined}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

export default IntakeTabs;
