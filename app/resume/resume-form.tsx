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
 * request rather than reading it back from anywhere. See `docs/PRD.md`
 * ("Resume handling", "Risks" → "Resume leakage").
 */

import { useState, type CSSProperties, type FormEvent } from 'react';
import { MAX_UPLOAD_BYTES } from '@/lib/resume/constants';
import type { ResumeIntakeResult } from '@/lib/resume/types';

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
    <form onSubmit={handleSubmit} noValidate>
      <div style={styles.field}>
        <label htmlFor="resume-text" style={styles.label}>
          Paste resume text
        </label>
        <textarea
          id="resume-text"
          name="text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={12}
          style={styles.textarea}
        />
      </div>

      <div style={styles.field}>
        <label htmlFor="resume-file" style={styles.label}>
          Or upload a resume file (.txt or .pdf)
        </label>
        <input
          id="resume-file"
          name="file"
          type="file"
          accept=".txt,.pdf"
          onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          style={styles.input}
        />
        <p style={styles.help}>
          Maximum file size: {formatUploadLimit(MAX_UPLOAD_BYTES)}.
        </p>
      </div>

      <button type="submit" disabled={pending} style={styles.button}>
        {pending ? 'Extracting…' : 'Extract resume'}
      </button>

      {/*
       * Alert region, always mounted so the change is announced. An empty
       * node announces nothing; populating it announces the failure.
       */}
      <div role="alert">
        {error !== null ? (
          <p style={styles.error}>
            <strong>Error:</strong> {error}
          </p>
        ) : null}
      </div>

      {result !== null ? (
        <section aria-labelledby="resume-result-heading" style={styles.result}>
          <h2 id="resume-result-heading" style={styles.resultHeading}>
            Extracted resume text
          </h2>
          <p style={styles.meta}>
            Source: {result.source === 'file' ? 'uploaded file' : 'pasted text'}
            {result.source === 'file'
              ? ` · ${formatBytes(result.bytes)}`
              : null}
            {typeof result.pages === 'number'
              ? ` · ${result.pages} page${result.pages === 1 ? '' : 's'}`
              : null}
            {` · ${result.characters.toLocaleString()} characters`}
          </p>
          <pre style={styles.pre}>{result.text}</pre>
        </section>
      ) : null}
    </form>
  );
}

/**
 * Inline styles only: the project has no CSS framework, and this milestone
 * adds no stylesheet (see `app/globals.css` for the one global class in use).
 *
 * Colour is deliberately minimal. The error and result regions are told apart
 * by their text ("Error:" against the "Extracted resume text" heading) and by
 * the alert landmark, never by hue — so nothing depends on colour perception.
 * No foreground/background pair is set, leaving text to inherit the page's
 * `color-scheme: light dark` defaults and keep accessible contrast.
 */
const styles: Record<string, CSSProperties> = {
  field: { marginBottom: '1rem', display: 'flex', flexDirection: 'column' },
  label: { fontWeight: 600, marginBottom: '0.25rem' },
  textarea: {
    width: '100%',
    font: 'inherit',
    padding: '0.5rem',
    resize: 'vertical',
  },
  input: { font: 'inherit' },
  help: { margin: '0.25rem 0 0', fontSize: '0.875rem' },
  button: {
    font: 'inherit',
    padding: '0.5rem 1rem',
    cursor: 'pointer',
    minHeight: '24px',
  },
  error: {
    border: '1px solid',
    borderLeftWidth: '4px',
    padding: '0.5rem 0.75rem',
    marginTop: '1rem',
  },
  result: { marginTop: '1.5rem' },
  resultHeading: { marginBottom: '0.25rem' },
  meta: { margin: '0 0 0.5rem', fontSize: '0.875rem' },
  pre: {
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    border: '1px solid',
    padding: '0.75rem',
    margin: 0,
    maxHeight: '24rem',
    overflow: 'auto',
  },
};
