/**
 * `/doc/<token>` renderer — the shareable prep doc (WAY-124).
 *
 * A Server Component: no `'use client'`, no hooks, no browser APIs. Everything it
 * renders comes from the stored `PrepDocContent`; there is no hardcoded example
 * fact anywhere in this file. React escapes every interpolation, and
 * `dangerouslySetInnerHTML` is never used — the doc quotes raw lines out of a
 * resume and raw snippets off the web, so both are untrusted text.
 *
 * ## Two content versions
 *
 * - `version: 1` is the legacy shape (flat `questions: string[]`, no research
 *   object). Docs already in the database and already-shared links use it, so the
 *   legacy rendering below is kept byte-for-byte compatible with the markup the
 *   original tests assert.
 * - `version: 2` carries the full pipeline output: sourced research facts,
 *   categorized questions with their evidence, resume-grounded talking points, and
 *   the source list. That is what this file mostly deals with.
 *
 * ## The anti-fabrication rule, in the renderer
 *
 * Every downstream step in this repo is extractive: a `ResearchFact.text` is a
 * verbatim substring of the snippet of the source it cites, and every
 * `QuestionGrounding.excerpt` is a verbatim substring of the input it names. This
 * renderer's job is to not undo that. So:
 *
 * - Fact and excerpt text is rendered verbatim, always followed by the citation
 *   that backs it.
 * - When research found nothing (`status: 'no_info'` / `'ambiguous'`), the notes
 *   ARE the content. They are rendered verbatim and nothing is substituted for
 *   them — in particular there is no "we couldn't find anything, but here's a
 *   summary" filler, because that would be a claim the pipeline never made.
 * - A question with no talking-point set renders with no points. Points are never
 *   synthesized to fill a gap.
 * - If there are no sources, the section says so and points back at the notes.
 */

import type { PrepDocContent, PrepDocContentV1, PrepDocContentV2 } from '@/lib/prep-doc-content';
import type { PrepDocRow } from '@/lib/prep-docs';
import type { ResearchFact, ResearchSource } from '@/lib/research/types';
import type {
  QuestionCategory,
  QuestionGrounding,
  StarLabel,
  TalkingPointSet,
} from '@/lib/questions/types';
import styles from './PrepDocView.module.css';

/** The three question buckets, in the order they are rendered. */
const CATEGORY_ORDER: { key: QuestionCategory; heading: string }[] = [
  { key: 'behavioral', heading: 'Behavioral' },
  { key: 'technical', heading: 'Technical' },
  { key: 'company_fit', heading: 'Company fit' },
];

/** STAR beat → the capitalized prefix shown before the point. */
const STAR_LABELS: Record<StarLabel, string> = {
  situation: 'Situation:',
  task: 'Task:',
  action: 'Action:',
  result: 'Result:',
};

/**
 * A URL is only turned into a link if it survives `new URL()` AND is http(s).
 *
 * This is the one place user-influenced data could become an active link: source
 * URLs come off a web search, so a `javascript:` or `data:` URL would otherwise be
 * a stored-XSS vector in a document that is deliberately shared by link. Anything
 * that fails the check is rendered as inert text instead.
 */
function safeHttpUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  return raw;
}

/** Hostname for display, falling back to nothing if the URL will not parse. */
function displayHost(raw: string): string | null {
  try {
    return new URL(raw).hostname;
  } catch {
    return null;
  }
}

/** `[n]` marker linking to the `n`th source in the Sources section. */
function Citation({ sourceIndex }: { sourceIndex: number }) {
  const n = sourceIndex + 1;
  return (
    <a className={styles.citation} href={`#source-${n}`}>
      [{n}]
    </a>
  );
}

/**
 * One piece of evidence: a quoted excerpt plus, for research groundings, the
 * citation for the source it was lifted from.
 *
 * A resume grounding is labelled "From your resume:" so the candidate can tell
 * which of the two inputs a quote came from. Both kinds are rendered as a
 * blockquote — the excerpt is verbatim, so it is quoted, not paraphrased.
 */
function GroundingItem({ grounding }: { grounding: QuestionGrounding }) {
  if (grounding.kind === 'resume') {
    return (
      <li className={styles.evidenceItem}>
        <span>From your resume:</span>{' '}
        <blockquote className={styles.quote}>{grounding.excerpt}</blockquote>
      </li>
    );
  }
  return (
    <li className={styles.evidenceItem}>
      <blockquote className={styles.quote}>{grounding.excerpt}</blockquote>
      <Citation sourceIndex={grounding.sourceIndex} />
    </li>
  );
}

/** The evidence list under a question. Rendered only when there is evidence. */
function GroundingList({ items }: { items: QuestionGrounding[] }) {
  if (items.length === 0) return null;
  return (
    <ul className={styles.evidenceList}>
      {items.map((g, i) => (
        <GroundingItem key={i} grounding={g} />
      ))}
    </ul>
  );
}

/**
 * The talking points for one question.
 *
 * `set` is looked up by `set.questionIndex === index in questions.questions`, so a
 * set that does not line up with a question is simply never shown. `star` sets get
 * their beat capitalized in front of each point; `bullets` sets are a plain list.
 */
function TalkingPoints({ set }: { set: TalkingPointSet }) {
  if (set.points.length === 0) return null;
  return (
    <div className={styles.points}>
      <ul className={styles.pointList}>
        {set.points.map((p, i) => (
          <li className={styles.point} key={i}>
            {p.label ? (
              <strong className={styles.pointLabel}>{STAR_LABELS[p.label]}</strong>
            ) : null}{' '}
            {p.text}
            <GroundingList items={p.grounding} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A small verbatim list of pipeline notes. Never reworded. */
function Notes({ notes }: { notes: string[] }) {
  if (notes.length === 0) return null;
  return (
    <ul className={styles.noteList}>
      {notes.map((n, i) => (
        <li className={styles.note} key={i}>
          {n}
        </li>
      ))}
    </ul>
  );
}

/** One verbatim fact, followed by the citation for the source it came from. */
function Fact({ fact }: { fact: ResearchFact }) {
  return (
    <li className={styles.fact}>
      {fact.text} <Citation sourceIndex={fact.sourceIndex} />
    </li>
  );
}

/** A research subsection ("What they do" / "Recent news" / "Role focus"). */
function FactSection({ title, facts }: { title: string; facts: ResearchFact[] }) {
  if (facts.length === 0) return null;
  return (
    <div className={styles.subsection}>
      <h3 className={styles.subsectionTitle}>{title}</h3>
      <ul className={styles.factList}>
        {facts.map((f, i) => (
          <Fact key={i} fact={f} />
        ))}
      </ul>
    </div>
  );
}

/**
 * One source entry.
 *
 * `href` is emitted only for a URL that parses as http(s); otherwise the title is
 * plain text and the raw URL is shown as text so the reader can still see — and
 * judge — what the pipeline stored. Links open in a new tab with
 * `rel="noopener noreferrer"`.
 */
function SourceItem({ source, index }: { source: ResearchSource; index: number }) {
  const href = safeHttpUrl(source.url);
  const host = displayHost(source.url);
  return (
    <li className={styles.sourceItem} id={`source-${index + 1}`}>
      {href ? (
        <a
          className={styles.sourceTitle}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
        >
          {source.title}
        </a>
      ) : (
        <span className={styles.sourceTitle}>{source.title}</span>
      )}{' '}
      <span className={styles.sourceMeta}>
        {host ? <span>{host}</span> : <span>{source.url}</span>}
        {source.publishedDate ? <span> · {source.publishedDate}</span> : null}
      </span>
    </li>
  );
}

/**
 * The "View as Markdown" link in the header.
 *
 * `href` is supplied by the route (`app/doc/[token]/page.tsx`) rather than built
 * here, so this component never has to know the token or the markdown URL shape.
 * When the prop is absent nothing is rendered at all — not an empty anchor and not
 * a disabled one — so a caller that has no markdown endpoint to point at simply
 * gets the page it had before.
 *
 * It is a plain `<a>`, deliberately: the target is a server-rendered
 * `text/markdown` response, not a client route, so a full document navigation is
 * the correct behaviour and `next/link` would only add prefetching for a resource
 * the browser cannot render inline anyway.
 */
function MarkdownLink({ href }: { href: string }) {
  return (
    <p className={styles.markdownRow}>
      <a className={styles.markdownLink} href={href}>
        View as Markdown
      </a>
    </p>
  );
}

/** Legacy v1 rendering. Unchanged markup so existing links and tests still work. */
function LegacyPrepDoc({
  doc,
  content,
  markdownHref,
}: {
  doc: PrepDocRow;
  content: PrepDocContentV1;
  markdownHref?: string;
}) {
  const research = content.companyResearch?.trim() ?? '';
  const created = new Date(doc.createdAt).toISOString().slice(0, 10);
  return (
    <main className={styles.page}>
      <h1>
        Interview prep: {content.role} at {content.company}
      </h1>
      <p>
        Created <time dateTime={created}>{created}</time>
      </p>
      {markdownHref ? <MarkdownLink href={markdownHref} /> : null}
      <p>
        This link is unlisted. Anyone with the link can view this document.
      </p>
      <section>
        <h2>Company research</h2>
        <p>{research || 'No company research available.'}</p>
      </section>
      <section>
        <h2>Likely questions</h2>
        <ol>
          {content.questions.map((q, i) => (
            <li key={i}>{q}</li>
          ))}
        </ol>
      </section>
      <section>
        <h2>Talking points</h2>
        <ul>
          {content.talkingPoints.map((t, i) => (
            <li key={i}>{t}</li>
          ))}
        </ul>
      </section>
      <section>
        <h2>Resume excerpt</h2>
        <p>{content.resumeExcerpt}</p>
      </section>
    </main>
  );
}

/** Full v2 rendering: research, categorized questions with evidence, sources. */
function PrepDocV2({
  doc,
  content,
  markdownHref,
}: {
  doc: PrepDocRow;
  content: PrepDocContentV2;
  markdownHref?: string;
}) {
  const { research, questions, talkingPoints } = content;
  const created = new Date(doc.createdAt).toISOString().slice(0, 10);
  const researchOk = research.status === 'ok';
  const generationNotes = [...questions.notes, ...talkingPoints.notes];

  // A set is matched to a question by index. Built once rather than scanned per
  // question, so the lookup cannot silently drift if the arrays get long.
  const setByQuestionIndex = new Map<number, TalkingPointSet>();
  for (const set of talkingPoints.sets) {
    setByQuestionIndex.set(set.questionIndex, set);
  }

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>
          Interview prep: {content.role} at {content.company}
        </h1>
        <p className={styles.meta}>
          Created <time dateTime={created}>{created}</time>
        </p>
        {markdownHref ? <MarkdownLink href={markdownHref} /> : null}
        <p className={styles.notice}>
          This link is unlisted. Anyone with the link can view this document.
        </p>
        <p className={styles.resumeNote}>
          This document quotes lines from your resume. Those quotes are reproduced
          verbatim and are only visible to anyone you share this link with.
        </p>
      </header>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Company research</h2>
        {researchOk ? (
          <>
            <FactSection title="What they do" facts={research.whatTheyDo} />
            <FactSection title="Recent news" facts={research.recentInfo} />
            <FactSection title="Role focus" facts={research.roleFocus} />
          </>
        ) : null}
        <div className={styles.notes}>
          <Notes notes={research.notes} />
        </div>
      </section>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>Likely questions</h2>
        {CATEGORY_ORDER.map(({ key, heading }) => {
          const items = questions.questions
            .map((q, index) => ({ q, index }))
            .filter(({ q }) => q.category === key);
          if (items.length === 0) return null;
          return (
            <div className={styles.subsection} key={key}>
              <h3 className={styles.subsectionTitle}>{heading}</h3>
              <ol className={styles.questionList}>
                {items.map(({ q, index }) => (
                  <li className={styles.question} key={index}>
                    <span className={styles.questionText}>{q.text}</span>
                    {q.grounding.length > 0 ? (
                      <div className={styles.evidence}>
                        <GroundingList items={q.grounding} />
                      </div>
                    ) : null}
                    {setByQuestionIndex.has(index) ? (
                      <TalkingPoints set={setByQuestionIndex.get(index)!} />
                    ) : null}
                  </li>
                ))}
              </ol>
            </div>
          );
        })}
        {generationNotes.length > 0 ? (
          <div className={styles.notes}>
            <h3 className={styles.subsectionTitle}>Generation notes</h3>
            <Notes notes={generationNotes} />
          </div>
        ) : null}
      </section>

      <section className={styles.sources}>
        <h2 className={styles.sectionTitle}>Sources</h2>
        {research.sources.length === 0 ? (
          <p className={styles.empty}>
            No sources: the research step found no verifiable public information. See
            the research notes above for what was searched and what came back.
          </p>
        ) : (
          <ol className={styles.sourceList}>
            {research.sources.map((s, i) => (
              <SourceItem key={i} source={s} index={i} />
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

/**
 * The prep doc renderer.
 *
 * `markdownHref` is optional: when the caller supplies it, a "View as Markdown"
 * link is rendered near the header. `app/doc/[token]/page.tsx` passes
 * `/doc/<token>/markdown`; every other caller (and every existing test) omits it
 * and gets the markup it had before, unchanged.
 */
export function PrepDocView({ doc, markdownHref }: { doc: PrepDocRow; markdownHref?: string }) {
  const content: PrepDocContent = doc.content;
  if (content.version === 2) {
    return <PrepDocV2 doc={doc} content={content} markdownHref={markdownHref} />;
  }
  return <LegacyPrepDoc doc={doc} content={content} markdownHref={markdownHref} />;
}
