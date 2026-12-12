/**
 * `/resume` — resume intake page shell.
 *
 * A Server Component: it renders the static shell (heading + intro copy) and
 * hands off all interactivity to the client form in `./resume-form`. No state
 * or browser APIs live here, so none of this page's markup needs to ship as
 * client JavaScript.
 */

import Link from 'next/link';
import ResumeForm from './resume-form';

export default function ResumePage() {
  return (
    <main className="container">
      <h1>Resume intake</h1>
      <p>
        Paste your resume text or upload a .txt or .pdf file. The extracted text
        appears below; after that you enter a role and a company to generate a
        shareable prep doc. The resume text is kept in memory for the session
        only and is not saved to your browser.
      </p>
      <p>
        Prefer to skip extraction?{' '}
        <Link href="/">Paste your resume on the home page</Link> and generate a
        prep doc from there.
      </p>
      <ResumeForm />
    </main>
  );
}
