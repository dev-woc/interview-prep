'use client';

/**
 * Resume intake form. Client Component.
 *
 * Two intake paths, one submit control: a pasted-text textarea and a
 * `.txt`/`.pdf` file input, both posting to `POST /api/resume`. Extract
 * from the file when one is selected, otherwise from the pasted text.
 *
 * ## Resume text never leaves this component's React state
 *
 * The extracted text is held in `useState` for the lifetime of the page and
 * nowhere else. There is no browser persistence (no web storage and no client
 * database), and no copy of it is put in the URL — not a query parameter, not
 * a hash, and nothing passed to the router. The server is stateless too (see
 * `app/api/resume/route.ts`), so downstream features re-send the text per
 * request rather than reading it back from anywhere. Once extracted, the text
 * is re-sent only inside the POST body of the generate form below, so an
 * uploaded PDF can become a shareable prep doc without a round trip through
 * any storage. See `docs/PRD.md` ("Resume handling", "Risks" → "Resume
 * leakage").
 */

import { useActionState, useState, type FormEvent } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';
import { MAX_UPLOAD_BYTES } from '@/lib/resume/constants';
import type { ResumeIntakeResult } from '@/lib/resume/types';

const initialState: GenerateState = { error: null };

/** Readable file size for the human-facing summary line. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(1)} MB`;
}

/** The largest file this form will send, as "4 MB" for the helper text. */
function formatUploadLimit(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/**
 * Best-effort extraction of the server's human-readable error message.
 *
 * Failure bodies are documented as JSON, but that is a promise the network
 * does not always keep: a proxy or platform error can return HTML or nothing
 * at all. So parsing is attempted and a status-based fallback is used when it
 * fails, rather than letting `response.json()` reject.
 */
async function readErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const { message } = body as { message?: unknown };
      if (typeof message === 'string' && message.length > 0) return message;
    }
  } catch {
    // Non-JSON error body: fall through to the status-based fallback below.
  }
  return `That resume could not be processed (HTTP ${response.status}).`;
}

/**
 * Second intake step: turn already-extracted resume text into a prep doc.
 *
 * Presentational and self-contained. The extracted text arrives as a prop and
 * is carried to the server action as a hidden field, so the whole request stays
 * a single POST body — no URL, no router state, no storage. That is what makes
 * an uploaded PDF a usable starting point instead of a dead end.
 */
export function GenerateFromResume({ resumeText }: { resumeText: string }) {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);

  return (
    <section aria-labelledby="generate-heading" className="subsection">
      <h3 id="generate-heading">Generate a prep doc</h3>
      <p className="help">
        Enter the role and company. The resume text above is sent with this
        request only; it is not saved to your browser.
      </p>
      <form action={formAction}>
        <input type="hidden" name="resume" value={resumeText} />
        <div className="field">
          <label htmlFor="generate-role" className="label">
            Role
          </label>
          <input
            id="generate-role"
            name="role"
            type="text"
            required
            maxLength={200}
            className="control"
            placeholder="e.g. Senior Frontend Engineer"
          />
        </div>
        <div className="field">
          <label htmlFor="generate-company" className="label">
            Company
          </label>
          <input
            id="generate-company"
            name="company"
            type="text"
            required
            maxLength={200}
            className="control"
            placeholder="e.g. Acme Inc."
          />
        </div>
        {/*
         * Alert region, always mounted so the change is announced — the same
         * pattern the extraction form above uses. An empty node announces
         * nothing; populating it announces the failure.
         */}
        <div role="alert">
          {state.error ? (
            <p className="alert alert--error">
              <strong>Error:</strong> {state.error}
            </p>
          ) : null}
        </div>

        <button type="submit" disabled={pending} className="btn btn--primary">
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>
    </section>
  );
}

export default function ResumeForm() {
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ResumeIntakeResult | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setError(null);
    setResult(null);

    // Client-side mirror of the server's size cap. Rejecting here means an
    // oversize file is never sent over the wire. The limit comes from the
    // shared constant so the two checks cannot drift apart.
    if (file !== null && file.size > MAX_UPLOAD_BYTES) {
      setError(
        `That file is too large; the limit is ${formatUploadLimit(MAX_UPLOAD_BYTES)}.`,
      );
      return;
    }

    if (file === null && text.trim().length === 0) {
      setError('Provide resume text or a .txt/.pdf file.');
      return;
    }

    setPending(true);
    try {
      let response: Response;
      if (file !== null) {
        // multipart/form-data: the `file` field carries the upload.
        const body = new FormData();
        body.append('file', file);
        response = await fetch('/api/resume', { method: 'POST', body });
      } else {
        // application/json: `{ "text": "..." }`.
        response = await fetch('/api/resume', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
        });
      }

      if (!response.ok) {
        setError(await readErrorMessage(response));
        return;
      }

      const data: unknown = await response.json();
      if (
        typeof data === 'object' &&
        data !== null &&
        'text' in data &&
        typeof (data as { text: unknown }).text === 'string'
      ) {
        setResult(data as ResumeIntakeResult);
      } else {
        setError('The server returned an unexpected response. Please try again.');
      }
    } catch {
      // Network failure, or a body that did not parse. Either way this is a
      // handled state, never an unhandled rejection.
      setError('Could not complete the request. Check your connection and try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form onSubmit={handleSubmit} noValidate className="card">
        <div className="field">
          <label htmlFor="resume-text" className="label">
            Paste resume text
          </label>
          <textarea
            id="resume-text"
            name="text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={12}
            className="control"
            placeholder="Paste the plain text of your resume here…"
          />
        </div>

        <div className="field">
          <label htmlFor="resume-file" className="label">
            Or upload a resume file (.txt or .pdf)
          </label>
          <input
            id="resume-file"
            name="file"
            type="file"
            accept=".txt,.pdf"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            className="control control--file"
          />
          <p className="help">
            Maximum file size: {formatUploadLimit(MAX_UPLOAD_BYTES)}.
          </p>
        </div>

        <button type="submit" disabled={pending} className="btn btn--primary">
          {pending ? 'Extracting…' : 'Extract resume'}
        </button>

        {/*
         * Alert region, always mounted so the change is announced. An empty
         * node announces nothing; populating it announces the failure.
         */}
        <div role="alert">
          {error !== null ? (
            <p className="alert alert--error">
              <strong>Error:</strong> {error}
            </p>
          ) : null}
        </div>
      </form>

      {/*
       * Rendered outside the extraction form above: the generate step below is
       * its own form, and nesting one form inside another is invalid HTML. The
       * two stay independent — submitting one never submits the other.
       */}
      {result !== null ? (
        <section aria-labelledby="resume-result-heading" className="result">
          <h2 id="resume-result-heading">Extracted resume text</h2>
          <p className="result__meta">
            Source: {result.source === 'file' ? 'uploaded file' : 'pasted text'}
            {result.source === 'file'
              ? ` · ${formatBytes(result.bytes)}`
              : null}
            {typeof result.pages === 'number'
              ? ` · ${result.pages} page${result.pages === 1 ? '' : 's'}`
              : null}
            {` · ${result.characters.toLocaleString()} characters`}
          </p>
          <pre className="pre-box">{result.text}</pre>
          <GenerateFromResume resumeText={result.text} />
        </section>
      ) : null}
    </>
  );
}

/**
 * No inline styles: presentation comes from the shared design-system classes
 * in `app/globals.css` (`.card`, `.field`, `.label`, `.control`, `.btn`,
 * `.alert`, `.result`, `.pre-box`, `.subsection`), the same ones the home
 * page form uses, so the two intake forms cannot drift apart.
 *
 * Colour is deliberately not the only signal. The error and result regions are
 * told apart by their text ("Error:" against the "Extracted resume text"
 * heading) and by the alert landmark, never by hue alone — so nothing depends
 * on colour perception.
 */
