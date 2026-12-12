'use client';

import { useActionState } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';

const initialState: GenerateState = { error: null };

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
      <form action={formAction}>
        <div style={fieldGroupStyle}>
          <label htmlFor="resume" style={labelStyle}>Resume</label>
          <textarea
            id="resume"
            name="resume"
            rows={10}
            maxLength={20000}
            required
            style={fieldStyle}
          />
        </div>
        <div style={fieldGroupStyle}>
          <label htmlFor="role" style={labelStyle}>Role</label>
          <input
            id="role"
            name="role"
            type="text"
            maxLength={200}
            required
            style={fieldStyle}
          />
        </div>
        <div style={fieldGroupStyle}>
          <label htmlFor="company" style={labelStyle}>Company</label>
          <input
            id="company"
            name="company"
            type="text"
            maxLength={200}
            required
            style={fieldStyle}
          />
        </div>
        {state.error ? <p role="alert">{state.error}</p> : null}
        <button type="submit" disabled={pending} style={buttonStyle}>
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>
    </main>
  );
}
