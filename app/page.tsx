'use client';

/**
 * `/` — the paste-your-resume entry point.
 *
 * A Client Component (it uses `useActionState`), so it cannot export
 * `metadata`; it inherits the root layout's default title, "Interview Prep".
 * All presentation comes from the shared classes in `app/globals.css` —
 * there are no inline styles here.
 */

import { useActionState } from 'react';
import { generatePrepDoc, type GenerateState } from '@/app/actions';
import { IntakeTabs } from '@/app/intake-tabs';

const initialState: GenerateState = { error: null };

export default function Home() {
  const [state, formAction, pending] = useActionState(generatePrepDoc, initialState);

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

      <form action={formAction} className="card">
        <div className="field">
          <label htmlFor="resume" className="label">
            Resume
          </label>
          <textarea
            id="resume"
            name="resume"
            rows={10}
            maxLength={20000}
            required
            className="control"
            placeholder="Paste the plain text of your resume here…"
          />
        </div>
        <div className="field">
          <label htmlFor="role" className="label">
            Role
          </label>
          <input
            id="role"
            name="role"
            type="text"
            maxLength={200}
            required
            className="control"
            placeholder="e.g. Senior Frontend Engineer"
          />
        </div>
        <div className="field">
          <label htmlFor="company" className="label">
            Company
          </label>
          <input
            id="company"
            name="company"
            type="text"
            maxLength={200}
            required
            className="control"
            placeholder="e.g. Acme Inc."
          />
        </div>
        {/*
         * Alert region, always mounted so the change is announced. An empty
         * node announces nothing; populating it announces the failure.
         */}
        <div role="alert">
          {state.error ? <p className="alert alert--error">{state.error}</p> : null}
        </div>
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
