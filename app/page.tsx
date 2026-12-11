'use client';

import { useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';

/* --------------------------------------------------------------------------
 * API contract types (defined locally; the research worker owns lib/research)
 * ------------------------------------------------------------------------ */

type ResearchSource = {
  title: string;
  url: string;
  snippet: string;
  publishedDate: string | null;
};

type ResearchFact = {
  text: string;
  sourceIndex: number;
};

type ResearchStatus = 'ok' | 'no_info' | 'ambiguous';
type NoInfoReason = 'no_results' | 'search_failed' | 'provider_unavailable';

type ResearchResult = {
  company: string;
  role: string;
  status: ResearchStatus;
  reason?: NoInfoReason;
  whatTheyDo: ResearchFact[];
  recentInfo: ResearchFact[];
  roleFocus: ResearchFact[];
  sources: ResearchSource[];
  queries: string[];
  notes: string[];
};

/* --------------------------------------------------------------------------
 * Runtime narrowing of the `unknown` fetch payload (no `any`)
 * ------------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isResearchStatus(value: unknown): value is ResearchStatus {
  return value === 'ok' || value === 'no_info' || value === 'ambiguous';
}

function isNoInfoReason(value: unknown): value is NoInfoReason {
  return (
    value === 'no_results' ||
    value === 'search_failed' ||
    value === 'provider_unavailable'
  );
}

function parseSource(value: unknown): ResearchSource | null {
  if (!isRecord(value)) return null;
  const { title, url, snippet, publishedDate } = value;
  if (typeof title !== 'string') return null;
  if (typeof url !== 'string') return null;
  if (typeof snippet !== 'string') return null;
  if (
    publishedDate !== undefined &&
    publishedDate !== null &&
    typeof publishedDate !== 'string'
  ) {
    return null;
  }
  return {
    title,
    url,
    snippet,
    publishedDate: typeof publishedDate === 'string' ? publishedDate : null,
  };
}

function parseFact(value: unknown): ResearchFact | null {
  if (!isRecord(value)) return null;
  const { text, sourceIndex } = value;
  if (typeof text !== 'string') return null;
  if (typeof sourceIndex !== 'number' || !Number.isInteger(sourceIndex)) {
    return null;
  }
  return { text, sourceIndex };
}

function parseSourceList(value: unknown): ResearchSource[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: ResearchSource[] = [];
  for (const item of value) {
    const source = parseSource(item);
    if (source === null) return null;
    parsed.push(source);
  }
  return parsed;
}

function parseFactList(value: unknown): ResearchFact[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: ResearchFact[] = [];
  for (const item of value) {
    const fact = parseFact(item);
    if (fact === null) return null;
    parsed.push(fact);
  }
  return parsed;
}

function parseStringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const parsed: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    parsed.push(item);
  }
  return parsed;
}

function parseResearchResult(value: unknown): ResearchResult | null {
  if (!isRecord(value)) return null;

  const { company, role, status, reason } = value;
  if (typeof company !== 'string') return null;
  if (typeof role !== 'string') return null;
  if (!isResearchStatus(status)) return null;

  const whatTheyDo = parseFactList(value.whatTheyDo);
  const recentInfo = parseFactList(value.recentInfo);
  const roleFocus = parseFactList(value.roleFocus);
  const sources = parseSourceList(value.sources);
  const queries = parseStringList(value.queries);
  const notes = parseStringList(value.notes);

  if (whatTheyDo === null) return null;
  if (recentInfo === null) return null;
  if (roleFocus === null) return null;
  if (sources === null) return null;
  if (queries === null) return null;
  if (notes === null) return null;

  const result: ResearchResult = {
    company,
    role,
    status,
    whatTheyDo,
    recentInfo,
    roleFocus,
    sources,
    queries,
    notes,
  };

  if (status === 'no_info' && isNoInfoReason(reason)) {
    result.reason = reason;
  }

  return result;
}

function parseErrorMessage(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const message = value.error;
  if (typeof message !== 'string' || message.trim() === '') return null;
  return message;
}

function humanizeReason(reason: NoInfoReason): string {
  return reason.replace(/_/g, ' ');
}

/* --------------------------------------------------------------------------
 * Styles (inline only; adapts to light/dark via color-scheme)
 * ------------------------------------------------------------------------ */

const border = '1px solid rgba(128, 128, 128, 0.35)';

const pageStyle: CSSProperties = {
  maxWidth: '48rem',
  width: '100%',
  margin: '0 auto',
  paddingBottom: '3rem',
};

const formStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '1rem',
  margin: '1.5rem 0 2rem',
  padding: '1rem',
  border,
  borderRadius: '0.5rem',
};

const fieldStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '0.35rem',
};

const labelStyle: CSSProperties = {
  fontWeight: 600,
};

const inputStyle: CSSProperties = {
  width: '100%',
  maxWidth: '100%',
  boxSizing: 'border-box',
  minHeight: '2.75rem',
  padding: '0.55rem 0.7rem',
  fontSize: '1rem',
  lineHeight: 1.4,
  border,
  borderRadius: '0.35rem',
};

const buttonStyle: CSSProperties = {
  minHeight: '2.75rem',
  padding: '0.6rem 1.1rem',
  fontSize: '1rem',
  fontWeight: 600,
  border,
  borderRadius: '0.35rem',
  cursor: 'pointer',
};

const sectionStyle: CSSProperties = {
  marginTop: '1.75rem',
};

const h2Style: CSSProperties = {
  fontSize: '1.15rem',
  margin: '0 0 0.5rem',
};

const listStyle: CSSProperties = {
  margin: 0,
  paddingLeft: '1.25rem',
  display: 'flex',
  flexDirection: 'column',
  gap: '0.5rem',
};

const listItemStyle: CSSProperties = {
  overflowWrap: 'anywhere',
};

const mutedStyle: CSSProperties = {
  opacity: 0.75,
  fontSize: '0.875rem',
};

const notesStyle: CSSProperties = {
  marginTop: '1.25rem',
  opacity: 0.8,
  fontSize: '0.9rem',
};

const noteParagraphStyle: CSSProperties = {
  margin: '0 0 0.35rem',
};

const statusBoxBase: CSSProperties = {
  margin: '1rem 0 1.5rem',
  padding: '0.9rem 1rem',
  borderRadius: '0.5rem',
};

const noInfoBoxStyle: CSSProperties = {
  ...statusBoxBase,
  border: '2px solid #b45309',
  background: 'rgba(217, 119, 6, 0.14)',
};

const ambiguousBoxStyle: CSSProperties = {
  ...statusBoxBase,
  border: '2px dashed #a16207',
  background: 'rgba(202, 138, 4, 0.12)',
};

const loadingBoxStyle: CSSProperties = {
  ...statusBoxBase,
  border,
  background: 'rgba(128, 128, 128, 0.08)',
};

const errorBoxStyle: CSSProperties = {
  ...statusBoxBase,
  border: '2px solid #b91c1c',
  background: 'rgba(220, 38, 38, 0.12)',
};

const statusHeadingStyle: CSSProperties = {
  fontSize: '1.1rem',
  margin: '0 0 0.4rem',
};

/* --------------------------------------------------------------------------
 * Presentational subcomponents
 * ------------------------------------------------------------------------ */

function FactSection({
  id,
  title,
  facts,
  sources,
}: {
  id: string;
  title: string;
  facts: ResearchFact[];
  sources: ResearchSource[];
}) {
  if (facts.length === 0) return null;

  return (
    <section aria-labelledby={id} style={sectionStyle}>
      <h2 id={id} style={h2Style}>
        {title}
      </h2>
      <ul style={listStyle}>
        {facts.map((fact, index) => {
          // Defend against a malformed/missing index rather than crashing.
          const source: ResearchSource | undefined =
            sources[fact.sourceIndex];
          return (
            <li key={`${id}-${index}`} style={listItemStyle}>
              <span>{fact.text}</span>
              {source ? (
                <>
                  {' '}
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noreferrer noopener"
                    style={mutedStyle}
                  >
                    [{fact.sourceIndex + 1}] {source.title}
                  </a>
                </>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function NotesList({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <div style={notesStyle}>
      {notes.map((note, index) => (
        <p key={`note-${index}`} style={noteParagraphStyle}>
          {note}
        </p>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------------------
 * Page
 * ------------------------------------------------------------------------ */

type RequestState = 'idle' | 'loading' | 'success' | 'error';

export default function Home() {
  const [company, setCompany] = useState('');
  const [role, setRole] = useState('');
  const [requestState, setRequestState] = useState<RequestState>('idle');
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isLoading = requestState === 'loading';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedCompany = company.trim();
    const trimmedRole = role.trim();

    if (trimmedCompany === '' || trimmedRole === '') {
      setResult(null);
      setRequestState('error');
      setErrorMessage('Please enter both a company and a role.');
      return;
    }

    setResult(null);
    setErrorMessage(null);
    setRequestState('loading');

    try {
      const response = await fetch('/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          company: trimmedCompany,
          role: trimmedRole,
        }),
      });

      let payload: unknown = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (!response.ok) {
        const message =
          parseErrorMessage(payload) ??
          `The research request failed (HTTP ${response.status}).`;
        setResult(null);
        setRequestState('error');
        setErrorMessage(message);
        return;
      }

      const parsed = parseResearchResult(payload);
      if (parsed === null) {
        setResult(null);
        setRequestState('error');
        setErrorMessage(
          'The research service returned an unexpected response.',
        );
        return;
      }

      setResult(parsed);
      setErrorMessage(null);
      setRequestState('success');
    } catch {
      setResult(null);
      setRequestState('error');
      setErrorMessage(
        'Could not reach the research service. Check your connection and try again.',
      );
    }
  }

  const hasAnyFacts =
    result !== null &&
    (result.whatTheyDo.length > 0 ||
      result.recentInfo.length > 0 ||
      result.roleFocus.length > 0);

  return (
    <main className="container" style={pageStyle}>
      <h1>interview-prep</h1>
      <p style={{ margin: '0.25rem 0 0' }}>
        Look up what a company does, what is recent, and what a role focuses on
        {' — '}every claim linked to a real source.
      </p>

      <form style={formStyle} onSubmit={handleSubmit} noValidate>
        <div style={fieldStyle}>
          <label htmlFor="company" style={labelStyle}>
            Company
          </label>
          <input
            id="company"
            name="company"
            type="text"
            style={inputStyle}
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            placeholder="Anthropic"
            autoComplete="organization"
            required
          />
        </div>

        <div style={fieldStyle}>
          <label htmlFor="role" style={labelStyle}>
            Role
          </label>
          <input
            id="role"
            name="role"
            type="text"
            style={inputStyle}
            value={role}
            onChange={(event) => setRole(event.target.value)}
            placeholder="Software Engineer"
            autoComplete="organization-title"
            required
          />
        </div>

        <button
          type="submit"
          style={{ ...buttonStyle, opacity: isLoading ? 0.6 : 1 }}
          disabled={isLoading}
        >
          {isLoading ? 'Researching…' : 'Research'}
        </button>
      </form>

      {isLoading ? (
        <div role="status" style={loadingBoxStyle}>
          Researching…
        </div>
      ) : null}

      {requestState === 'error' && errorMessage !== null ? (
        <div role="alert" style={errorBoxStyle}>
          <h2 style={statusHeadingStyle}>Something went wrong</h2>
          <p style={{ margin: 0 }}>{errorMessage}</p>
        </div>
      ) : null}

      {result !== null && result.status === 'no_info' ? (
        <div role="status" style={noInfoBoxStyle}>
          <h2 style={statusHeadingStyle}>No reliable information found</h2>
          {result.notes.map((note, index) => (
            <p key={`no-info-${index}`} style={noteParagraphStyle}>
              {note}
            </p>
          ))}
          {result.reason !== undefined ? (
            <p style={{ ...mutedStyle, margin: '0.35rem 0 0' }}>
              Reason: {humanizeReason(result.reason)}
            </p>
          ) : null}
        </div>
      ) : null}

      {result !== null && result.status === 'ambiguous' ? (
        <div role="status" style={ambiguousBoxStyle}>
          <h2 style={statusHeadingStyle}>Ambiguous result</h2>
          {result.notes.map((note, index) => (
            <p key={`ambiguous-${index}`} style={noteParagraphStyle}>
              {note}
            </p>
          ))}
        </div>
      ) : null}

      {result !== null && result.status === 'ok' ? (
        <>
          {!hasAnyFacts ? (
            <p style={mutedStyle}>
              No facts could be extracted for this company and role.
            </p>
          ) : null}

          <FactSection
            id="what-they-do"
            title="What they do"
            facts={result.whatTheyDo}
            sources={result.sources}
          />
          <FactSection
            id="recent-info"
            title="Recent info"
            facts={result.recentInfo}
            sources={result.sources}
          />
          <FactSection
            id="role-focus"
            title="Role focus"
            facts={result.roleFocus}
            sources={result.sources}
          />

          {result.sources.length > 0 ? (
            <section aria-labelledby="sources-heading" style={sectionStyle}>
              <h2 id="sources-heading" style={h2Style}>
                Sources
              </h2>
              <ol style={listStyle}>
                {result.sources.map((source, index) => (
                  <li key={`source-${index}`} style={listItemStyle}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noreferrer noopener"
                    >
                      {source.title}
                    </a>{' '}
                    <span style={mutedStyle}>
                      {source.publishedDate === null
                        ? 'date unknown'
                        : source.publishedDate}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          <NotesList notes={result.notes} />

          {result.queries.length > 0 ? (
            <section aria-labelledby="queries-heading" style={sectionStyle}>
              <h2
                id="queries-heading"
                style={{ ...h2Style, fontSize: '0.95rem', opacity: 0.8 }}
              >
                Search queries issued
              </h2>
              <ul style={{ ...listStyle, ...mutedStyle }}>
                {result.queries.map((query, index) => (
                  <li key={`query-${index}`}>{query}</li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
