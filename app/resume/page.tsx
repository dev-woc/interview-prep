/**
 * `/resume` — resume intake page shell.
 *
 * A Server Component: it renders the static shell (heading + intro copy) and
 * hands off all interactivity to the client form in `./resume-form`. No state
 * or browser APIs live here, so none of this page's markup needs to ship as
 * client JavaScript.
 */

import ResumeForm from './resume-form';

export default function ResumePage() {
  return (
    <main className="container">
      <h1>Resume intake</h1>
      <p>
        Paste your resume text or upload a .txt or .pdf file. The extracted text
        appears below and is kept in memory for the session only. It is not
        saved to your browser.
      </p>
      <ResumeForm />
    </main>
  );
}
