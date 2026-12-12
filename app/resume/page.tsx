/**
 * `/resume` — the upload-a-file entry point.
 *
 * A Server Component: it renders the static shell (heading, intro copy and the
 * paste/upload tabs) and hands off all interactivity to the client form in
 * `./resume-form`. No state or browser APIs live here, so none of this page's
 * markup needs to ship as client JavaScript.
 */

import type { Metadata } from 'next';
import { IntakeTabs } from '@/app/intake-tabs';
import ResumeForm from './resume-form';

/** Rendered as "Upload your resume · Interview Prep" by the root title template. */
export const metadata: Metadata = {
  title: 'Upload your resume',
};

export default function ResumePage() {
  return (
    <main className="container">
      <h1>Upload your resume</h1>
      <p>
        Upload a .txt or .pdf file (or paste the text) and we&apos;ll pull out the
        plain text. Check it over, then enter a role and a company to get a
        shareable prep doc. Your resume text is kept in this page&apos;s memory
        only and is not saved to your browser.
      </p>
      <IntakeTabs current="upload" />
      <ResumeForm />
    </main>
  );
}
