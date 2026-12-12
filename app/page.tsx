'use client';

import { useActionState } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';

const initialState: GenerateState = { error: null };

/** Full-width fields that do not overflow a narrow phone screen. */
const fieldStyle = { width: '100%', boxSizing: 'border-box' } as const;

export default function Home() {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);

  return (
    <main>
      <h1>interview-prep</h1>
      <p>
        Company research comes from live public web search — Wikipedia, or Tavily if
        configured. Anyone with the share link can view the generated doc, and it quotes
        lines from your resume.
      </p>
      <p>
        <a href="/resume">Go to resume intake</a>
      </p>
      <form action={formAction}>
        <div>
          <label htmlFor="resume">Resume</label>
          <br />
          <textarea
            id="resume"
            name="resume"
            rows={10}
            maxLength={20000}
            required
            style={fieldStyle}
          />
        </div>
        <div>
          <label htmlFor="role">Role</label>
          <br />
          <input
            id="role"
            name="role"
            type="text"
            maxLength={200}
            required
            style={fieldStyle}
          />
        </div>
        <div>
          <label htmlFor="company">Company</label>
          <br />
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
        <button type="submit" disabled={pending}>
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>
    </main>
  );
}
