import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import type React from 'react';
import './globals.css';

export const metadata: Metadata = {
  // `template` applies to child segments (e.g. `/resume`, `/doc/<token>`);
  // `default` is what `/` and any segment without its own title shows.
  title: {
    default: 'Interview Prep',
    template: '%s · Interview Prep',
  },
  description:
    'Paste your resume, name the role and company, and get a shareable interview prep doc.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

/**
 * Full-bleed site header with the brand link home.
 *
 * Not exported: Next validates a layout module's exports, so the header and
 * footer stay private and the tests render `RootLayout` itself.
 */
function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner">
        <Link href="/" className="brand">
          Interview Prep
        </Link>
      </div>
    </header>
  );
}

/**
 * Site footer. The copy has to match what the app actually does: the resume is
 * not stored on its own, but a generated prep doc can quote lines from it and is
 * readable by anyone holding the doc's link (see docs/resume-handling.md and the
 * notice on the doc page itself).
 */
function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>
        Interview Prep — prep docs can quote your resume and are readable by anyone with
        the link.
      </p>
    </footer>
  );
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        {children}
        <SiteFooter />
      </body>
    </html>
  );
}
