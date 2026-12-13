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
 *
 * ## Text longer than a prep doc accepts
 *
 * Extraction accepts far more text than generation does. When the extracted
 * text trims to more than `MAX_GENERATE_RESUME_CHARS`, the read-only preview is
 * dropped and the generate form shows the text in an editable textarea, with a
 * warning, a live counter, and its submit controls disabled until the text
 * fits. The edited draft is still React state only, and still leaves the page
 * only inside the generate POST body.
 */

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';
import { FieldError, FormAlert } from '@/app/components/form-feedback';
import { MAX_GENERATE_RESUME_CHARS, MAX_UPLOAD_BYTES } from '@/lib/resume/constants';
import type { ResumeIntakeResult } from '@/lib/resume/types';

const initialState: GenerateState = { error: null };

/** The visible fields of the generate step; the resume rides in a hidden input. */
type GenerateField = 'role' | 'company';
type GenerateFieldErrors = Partial<Record<GenerateField, string>>;

/** Field order, which is also the order focus looks for the first invalid one. */
const GENERATE_FIELDS: readonly GenerateField[] = ['role', 'company'];

/** The same per-field messages the server action returns, so both paths read alike. */
const REQUIRED_MESSAGES: Record<GenerateField, string> = {
  role: 'Role is required.',
  company: 'Company is required.',
};
const ALL_REQUIRED = 'Resume, role, and company are all required.';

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

/** "20,000"-style formatting, fixed to en-US so server and client agree. */
function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

/** True when the text is too long for the generate action to accept. */
function isOverGenerateLimit(text: string): boolean {
  return text.trim().length > MAX_GENERATE_RESUME_CHARS;
}

/**
 * Second intake step: turn already-extracted resume text into a prep doc.
 *
 * Presentational and self-contained. The extracted text arrives as a prop and
 * is carried to the server action in the form body, so the whole request stays
 * a single POST body — no URL, no router state, no storage. That is what makes
 * an uploaded PDF a usable starting point instead of a dead end.
 *
 * ## Over the generate limit
 *
 * Extraction accepts far more text than the generate action does. When the
 * extracted text trims to more than `MAX_GENERATE_RESUME_CHARS`, the hidden
 * field is replaced by an editable textarea inside this form, with a warning
 * and a live character counter. Role, company and the submit button sit in a
 * fieldset that stays disabled until the draft fits, so the user can trim the
 * resume here instead of hitting a server error they cannot fix. Once the
 * textarea is shown it stays shown, even after the draft drops below the
 * limit, so it never vanishes mid-edit. A new extraction remounts this
 * component (see the `key` in `ResumeForm`), which resets the draft.
 *
 * Role and company are controlled so their values survive a failed action:
 * React 19 resets uncontrolled fields after a form action completes.
 */
export function GenerateFromResume({ resumeText }: { resumeText: string }) {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);
  const [draft, setDraft] = useState(resumeText);
  const [editable] = useState(() => isOverGenerateLimit(resumeText));
  // Controlled (WAY-179), so they survive a failed submit; seeded from the server's
  // echoed values (WAY-178) for the first render after an error.
  const [role, setRole] = useState(state.values?.role ?? '');
  const [company, setCompany] = useState(state.values?.company ?? '');

  const draftLength = draft.trim().length;
  const over = draftLength > MAX_GENERATE_RESUME_CHARS;
  const limit = formatCount(MAX_GENERATE_RESUME_CHARS);

  const [clientErrors, setClientErrors] = useState<GenerateFieldErrors>({});
  const [clientMessage, setClientMessage] = useState<string | null>(null);

  const roleRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);

  const fieldErrors: GenerateFieldErrors = {
    role: state.fieldErrors?.role,
    company: state.fieldErrors?.company,
    ...clientErrors,
  };
  // The resume only has a visible field in WAY-179's over-limit edit mode. Otherwise
  // it rides in the hidden input, so a server `fieldErrors.resume` reaches the user
  // through the form-level alert.
  const resumeError = state.fieldErrors?.resume;
  const alertMessage =
    clientMessage ?? state.error ?? (editable ? null : (resumeError ?? null));

  // After each action result, move focus to the first field the server rejected.
  useEffect(() => {
    const elements = { role: roleRef, company: companyRef };
    const first = GENERATE_FIELDS.find((field) => state.fieldErrors?.[field]);
    if (first) elements[first].current?.focus();
  }, [state]);

  // Whitespace passes `required`; catch it here and skip the server round-trip.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const elements = { role: roleRef, company: companyRef };
    const errors: GenerateFieldErrors = {};
    for (const field of GENERATE_FIELDS) {
      if ((elements[field].current?.value ?? '').trim() === '') {
        errors[field] = REQUIRED_MESSAGES[field];
      }
    }
    const first = GENERATE_FIELDS.find((field) => errors[field]);
    if (first) {
      event.preventDefault();
      setClientErrors(errors);
      setClientMessage(ALL_REQUIRED);
      elements[first].current?.focus();
      return;
    }
    setClientErrors({});
    setClientMessage(null);
  }

  const roleError = fieldErrors.role;
  const companyError = fieldErrors.company;

  return (
    <section aria-labelledby="generate-heading" className="subsection">
      <h3 id="generate-heading">
        Generate a prep doc
      </h3>
      <p className="help">
        Enter the role and company. The resume text {editable ? 'below' : 'above'}{' '}
        is sent with this request only; it is not saved to your browser.
      </p>
      <form action={formAction} onSubmit={handleSubmit} aria-busy={pending ? true : undefined}>
        {editable ? (
          <>
            <p id="resume-limit-warning" role="status" className="alert alert--warning">
              {`This resume is ${formatCount(draftLength)} characters; generating a prep doc accepts at most ${limit}. `}
              {over ? 'Trim it below to continue.' : 'It fits now.'}
            </p>
            <div className="field">
              <label htmlFor="generate-resume" className="label">
                Resume text (edit to fit)
              </label>
              <textarea
                id="generate-resume"
                name="resume"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                rows={16}
                readOnly={pending}
                aria-describedby={`resume-limit-warning generate-resume-count${resumeError ? ' generate-resume-error' : ''}`}
                aria-invalid={over || Boolean(resumeError)}
                className="control"
              />
              <FieldError id="generate-resume-error" message={resumeError} />
              <p id="generate-resume-count" aria-live="polite" className="help">
                {`${formatCount(draftLength)} / ${limit} characters`}
              </p>
            </div>
          </>
        ) : (
          <input type="hidden" name="resume" value={draft} />
        )}
        <fieldset disabled={over || pending} className="fieldset-reset">
          <div className="field">
            <label htmlFor="generate-role" className="label">
              Role
            </label>
            <input
              ref={roleRef}
              id="generate-role"
              name="role"
              type="text"
              required
              maxLength={200}
              value={role}
              onChange={(event) => setRole(event.target.value)}
              aria-invalid={roleError ? true : undefined}
              aria-describedby={roleError ? 'generate-role-error' : undefined}
              className="control"
            />
            <FieldError id="generate-role-error" message={roleError} />
          </div>
          <div className="field">
            <label htmlFor="generate-company" className="label">
              Company
            </label>
            <input
              ref={companyRef}
              id="generate-company"
              name="company"
              type="text"
              required
              maxLength={200}
              value={company}
              onChange={(event) => setCompany(event.target.value)}
              aria-invalid={companyError ? true : undefined}
              aria-describedby={companyError ? 'generate-company-error' : undefined}
              className="control"
            />
            <FieldError id="generate-company-error" message={companyError} />
          </div>
          {/* Always-mounted alert region (inside FormAlert), so a change is announced. */}
          <FormAlert message={alertMessage} />
          {pending ? (
            <p className="pending-text">
              <span className="spinner" aria-hidden="true" />
              Researching company&hellip;
            </p>
          ) : null}

          <button
            type="submit"
            disabled={pending}
            aria-describedby={over ? 'generate-disabled-reason' : undefined}
            className="btn btn--primary"
          >
            {pending ? 'Generating…' : 'Generate prep doc'}
          </button>
          {over ? (
            <p id="generate-disabled-reason" className="help">
              {`Generate is disabled until the resume is ${limit} characters or fewer.`}
            </p>
          ) : null}
        </fieldset>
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
  // Bumped on every successful extraction and used as the generate form's
  // `key`, so a new extraction remounts it and resets the editable draft.
  const [extraction, setExtraction] = useState(0);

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
        setExtraction((n) => n + 1);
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
          <p className="help">
            Prep docs accept up to {formatCount(MAX_GENERATE_RESUME_CHARS)} characters.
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
          {/*
           * Over the generate limit, the editable textarea in the generate form
           * replaces this read-only preview rather than duplicating it.
           */}
          {isOverGenerateLimit(result.text) ? null : (
            <pre className="pre-box">{result.text}</pre>
          )}
          <GenerateFromResume key={extraction} resumeText={result.text} />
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
