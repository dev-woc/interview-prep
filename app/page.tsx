'use client';

/**
 * `/` — the paste-your-resume entry point.
 *
 * A Client Component (it uses `useActionState`), so it cannot export
 * `metadata`; it inherits the root layout's default title, "Interview Prep".
 * All presentation comes from the shared classes in `app/globals.css` —
 * there are no inline styles here.
 */

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';
import { FieldError, FormAlert } from '@/app/components/form-feedback';
import { IntakeTabs } from '@/app/intake-tabs';
import { ResumeTextarea } from '@/app/resume-textarea';

const initialState: GenerateState = { error: null };

type Field = 'resume' | 'role' | 'company';
type FieldErrors = Partial<Record<Field, string>>;

/** Field order, which is also the order focus looks for the first invalid one. */
const FIELDS: readonly Field[] = ['resume', 'role', 'company'];

/** The same per-field messages the server action returns, so both paths read alike. */
const REQUIRED_MESSAGES: Record<Field, string> = {
  resume: 'Resume is required.',
  role: 'Role is required.',
  company: 'Company is required.',
};
const ALL_REQUIRED = 'Resume, role, and company are all required.';

export default function Home() {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);
  const [clientErrors, setClientErrors] = useState<FieldErrors>({});
  const [clientMessage, setClientMessage] = useState<string | null>(null);

  const resumeRef = useRef<HTMLTextAreaElement>(null);
  const roleRef = useRef<HTMLInputElement>(null);
  const companyRef = useRef<HTMLInputElement>(null);
  const refs = { resume: resumeRef, role: roleRef, company: companyRef };

  const fieldErrors: FieldErrors = { ...state.fieldErrors, ...clientErrors };
  const alertMessage = clientMessage ?? state.error;

  // After each action result, move focus to the first field the server rejected.
  useEffect(() => {
    const elements = { resume: resumeRef, role: roleRef, company: companyRef };
    const first = FIELDS.find((field) => state.fieldErrors?.[field]);
    if (first) elements[first].current?.focus();
  }, [state]);

  // Whitespace passes `required`; catch it here and skip the server round-trip.
  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    const errors: FieldErrors = {};
    for (const field of FIELDS) {
      if ((refs[field].current?.value ?? '').trim() === '') {
        errors[field] = REQUIRED_MESSAGES[field];
      }
    }
    const first = FIELDS.find((field) => errors[field]);
    if (first) {
      event.preventDefault();
      setClientErrors(errors);
      setClientMessage(ALL_REQUIRED);
      refs[first].current?.focus();
      return;
    }
    setClientErrors({});
    setClientMessage(null);
  }

  function describe(field: Field) {
    const err = fieldErrors[field];
    return {
      'aria-invalid': err ? true : undefined,
      'aria-describedby': err ? `${field}-error` : undefined,
    } as const;
  }

  return (
    <main className="container">
      <section className="hero">
        <h1 className="hero__title">Interview Prep</h1>
        <p className="hero__lead">
          Turn your resume into a tailored interview prep doc for a specific role and
          company — likely questions, STAR talking points, and company research with
          sources.
        </p>
        <ol className="steps">
          <li>Paste your resume</li>
          <li>Enter the role and company</li>
          <li>Get a shareable prep doc</li>
        </ol>
      </section>

      <IntakeTabs current="paste" />

      <form action={formAction} onSubmit={handleSubmit} className="card" aria-busy={pending ? true : undefined}>
        <fieldset disabled={pending} className="fieldset-reset">
          <div className="field">
            <label htmlFor="resume" className="label">
              Resume
            </label>
            <ResumeTextarea
              placeholder="Paste the plain text of your resume here…"
              inputRef={resumeRef}
              defaultValue={state.values?.resume ?? ''}
              invalid={Boolean(fieldErrors.resume)}
              errorId="resume-error"
            />
            <FieldError id="resume-error" message={fieldErrors.resume} />
          </div>
          <div className="field">
            <label htmlFor="role" className="label">
              Role
            </label>
            <input
              ref={roleRef}
              id="role"
              name="role"
              type="text"
              maxLength={200}
              required
              defaultValue={state.values?.role ?? ''}
              {...describe('role')}
              className="control"
              placeholder="e.g. Senior Frontend Engineer"
            />
            <FieldError id="role-error" message={fieldErrors.role} />
          </div>
          <div className="field">
            <label htmlFor="company" className="label">
              Company
            </label>
            <input
              ref={companyRef}
              id="company"
              name="company"
              type="text"
              maxLength={200}
              required
              defaultValue={state.values?.company ?? ''}
              {...describe('company')}
              className="control"
              placeholder="e.g. Acme Inc."
            />
            <FieldError id="company-error" message={fieldErrors.company} />
          </div>
        </fieldset>
        <FormAlert message={alertMessage} />
        {pending ? (
          <p className="pending-text">
            <span className="spinner" aria-hidden="true" />
            Researching company&hellip;
          </p>
        ) : null}
        <button type="submit" disabled={pending} className="btn btn--primary">
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>

      <p className="note">
        Company research comes from public sources (Wikipedia, or Tavily web search when
        enabled), and every claim links to its source. Anyone with your doc&apos;s share
        link can view it, and it quotes lines from your resume.
      </p>
    </main>
  );
}
