'use client';

import { useActionState } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';

const initialState: GenerateState = { error: null };

export default function Home() {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);

  return (
    <main>
      <h1>interview-prep</h1>
      <p>
        Note: the generated content is placeholder content until the research pipeline lands.
      </p>
      <p>
        <a href="/resume">Go to resume intake</a>
      </p>
      <form action={formAction}>
        <div>
          <label htmlFor="resume">Resume</label>
          <br />
          <textarea id="resume" name="resume" rows={10} cols={60} maxLength={20000} required />
        </div>
        <div>
          <label htmlFor="role">Role</label>
          <br />
          <input id="role" name="role" type="text" maxLength={200} required />
        </div>
        <div>
          <label htmlFor="company">Company</label>
          <br />
          <input id="company" name="company" type="text" maxLength={200} required />
        </div>
        {state.error ? <p role="alert">{state.error}</p> : null}
        <button type="submit" disabled={pending}>
          {pending ? 'Generating…' : 'Generate prep doc'}
        </button>
      </form>
    </main>
  );
}
