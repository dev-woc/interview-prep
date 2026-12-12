'use client';

import { useActionState, useEffect, useRef, useState, type FormEvent } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';
import { FieldError, FormAlert } from '@/app/components/form-feedback';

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

/** Full-width fields that do not overflow a narrow phone screen. */
const fieldStyle = { width: '100%', boxSizing: 'border-box' } as const;

/** Keeps a comfortable gap between stacked field groups, even at 320px. */
const fieldGroupStyle = { marginBottom: '1rem' } as const;

/** Puts the label on its own line with a little breathing room above the control. */
const labelStyle = { display: 'block', marginBottom: '0.25rem' } as const;

/** A submit button big enough to hit with a thumb: at least 44x44. */
const buttonStyle = {
  minHeight: '44px',
  padding: '0 1.25rem',
  fontSize: '1rem',
  cursor: 'pointer',
} as const;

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
      <h1>interview-prep</h1>
      <p>
        Company research comes from live public web search — Wikipedia, or Tavily if
        configured. Anyone with the share link can view the generated doc, and it quotes
        lines from your resume.
      </p>
      <p>
        <a href="/resume">Resume intake (.txt/.pdf upload) — also generates a shareable doc</a>
      </p>
      <form action={formAction} onSubmit={handleSubmit}>
        <div style={fieldGroupStyle}>
          <label htmlFor="resume" style={labelStyle}>Resume</label>
          <textarea
            ref={resumeRef}
            id="resume"
            name="resume"
            rows={10}
            maxLength={20000}
            required
            defaultValue={state.values?.resume ?? ''}
            {...describe('resume')}
            style={fieldStyle}
          />
          <FieldError id="resume-error" message={fieldErrors.resume} />
        </div>
        <div style={fieldGroupStyle}>
          <label htmlFor="role" style={labelStyle}>Role</label>
          <input
            ref={roleRef}
            id="role"
            name="role"
            type="text"
            maxLength={200}
            required
            defaultValue={state.values?.role ?? ''}
            {...describe('role')}
            style={fieldStyle}
          />
          <FieldError id="role-error" message={fieldErrors.role} />
        </div>
        <div style={fieldGroupStyle}>
          <label htmlFor="company" style={labelStyle}>Company</label>
          <input
            ref={companyRef}
            id="company"
            name="company"
            type="text"
            maxLength={200}
            required
            defaultValue={state.values?.company ?? ''}
            {...describe('company')}
            style={fieldStyle}
          />
          <FieldError id="company-error" message={fieldErrors.company} />
        </div>
        <FormAlert message={alertMessage} />
        <button type="submit" disabled={pending} style={buttonStyle}>
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>
    </main>
  );
}
