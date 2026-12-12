/**
 * Markdown export of a prep doc (WAY-124).
 *
 * `prepDocToMarkdown` renders the *same* stored document that
 * `components/PrepDocView.tsx` renders as HTML, as plain markdown. The two
 * renderers are deliberately separate files: the HTML page is a React tree with
 * anchors, CSS modules and a "view as markdown" affordance, while this is a text
 * artifact meant to be pasted into a note, a chat window, or a gist.
 *
 * ## Purity
 *
 * This module is pure: no I/O, no clock, no network, no database, no `console`.
 * The same document always produces the same string, which is what makes it
 * testable without a database and safe to call from a route handler.
 *
 * ## Anti-fabrication, in the serializer
 *
 * Every downstream step in this repo is extractive, and `PrepDocView` is careful
 * not to undo that. This module holds the same line:
 *
 * - Only fields that exist in the stored doc are written. Nothing is summarized,
 *   reworded, padded, reordered within a section, or invented.
 * - A `no_info` / `ambiguous` research result renders its status and its notes,
 *   never a substituted "summary" — that would be a claim the pipeline never made.
 * - A question with no talking-point set renders with no points, and a
 *   talking-point set that does not line up with a question is never shown.
 * - With no sources, the section says so in the same words the HTML page uses.
 *
 * ## Escaping
 *
 * The doc quotes raw lines out of a resume and raw snippets off the web, so every
 * piece of doc-derived text is untrusted. In HTML, React escapes it; here, the
 * escaping is explicit (`escapeInline`). Text is escaped for markdown-significant
 * characters, and any URL that is not a plain http(s) URL is written as inert,
 * escaped text rather than as a link target — the same rule `PrepDocView` applies
 * in its `safeHttpUrl` helper, for the same reason: a `javascript:` or `data:`
 * URL in a document that is deliberately shared by link would otherwise be a
 * stored-XSS vector.
 *
 * ## Privacy
 *
 * v2 stores no raw resume text — the only resume-derived strings in it are the
 * verbatim excerpts a question already quotes as its grounding, and those are
 * exactly what this module writes out (and why). v1's `resumeExcerpt` is a field
 * of the stored document itself, already rendered by the HTML page to the same
 * bearer of the same token; reproducing it here discloses nothing the stored doc
 * does not already contain. Nothing beyond the stored document is read, and no
 * part of the resume that is not in the document is ever emitted.
 */

import type {
  PrepDocContent,
  PrepDocContentV1,
  PrepDocContentV2,
} from '@/lib/prep-doc-content';
import type {
  GeneratedQuestion,
  QuestionCategory,
  QuestionGrounding,
  StarLabel,
  TalkingPointSet,
} from '@/lib/questions/types';
import type { ResearchFact, ResearchResult, ResearchSource } from '@/lib/research/types';

/** The three question buckets, in the order `PrepDocView` renders them. */
const CATEGORY_ORDER: { key: QuestionCategory; heading: string }[] = [
  { key: 'behavioral', heading: 'Behavioral' },
  { key: 'technical', heading: 'Technical' },
  { key: 'company_fit', heading: 'Company fit' },
];

/** STAR beat → the bold prefix in front of the point, worded as the HTML page words it. */
const STAR_LABELS: Record<StarLabel, string> = {
  situation: 'Situation:',
  task: 'Task:',
  action: 'Action:',
  result: 'Result:',
};

/**
 * Shown when the document has no sources. This is the sentence the HTML page
 * renders, kept verbatim so the two representations of one document agree.
 */
const NO_SOURCES_MESSAGE =
  'No sources: the research step found no verifiable public information. See the research notes above for what was searched and what came back.';

/** Continuation indent for blocks nested inside a `1. ` list item. */
const INDENT = '    ';

/** Markdown-significant characters that are escaped anywhere in inline text. */
const MARKDOWN_SIGNIFICANT = /[\\`*_[\]<>|]/g;

// ---------------------------------------------------------------------------
// Escaping
// ---------------------------------------------------------------------------

/**
 * Escape markdown-significant characters and collapse the text onto one line.
 *
 * Newlines are collapsed because every field this is applied to is rendered on a
 * single line (a fact, an excerpt, a note, a title) — and in HTML those same
 * fields collapse their whitespace anyway. `#` is escaped only where it would
 * otherwise start a line, since a mid-line `#` is inert.
 *
 * The backslash is escaped as part of the same pass, so the backslashes this
 * function introduces are never re-escaped.
 */
function escapeInline(raw: string): string {
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  const escaped = collapsed.replace(MARKDOWN_SIGNIFICANT, (ch) => `\\${ch}`);
  return escaped.replace(/^#/, '\\#');
}

/**
 * A URL is only turned into a link if it survives `new URL()`, is http(s), and
 * contains nothing that would break out of a markdown link destination.
 *
 * Mirrors `safeHttpUrl` in `PrepDocView`: source URLs come off a web search, so
 * anything else is written as inert text instead of becoming an active link.
 */
function safeHttpUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  // Whitespace, parens or angle brackets would terminate the destination early.
  if (/[\s()<>]/.test(raw)) return null;
  return raw;
}

/** `[n]` marker for the `n`th source, 1-based, matching the Sources list order. */
function citation(sourceIndex: number): string | null {
  if (!Number.isInteger(sourceIndex) || sourceIndex < 0) return null;
  return `[${sourceIndex + 1}]`;
}

/** A citation appended to `text`, or `text` alone when there is no usable index. */
function withCitation(text: string, sourceIndex: number): string {
  const marker = citation(sourceIndex);
  return marker ? `${text} ${marker}` : text;
}

/**
 * The date part of an ISO-8601 timestamp, or `null` if it does not parse.
 *
 * The HTML page shows a date rather than a timestamp, so this does the same; an
 * unparseable value falls back to the raw string rather than being dropped.
 */
function isoDateOnly(raw: string): string | null {
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------------------
// Small pieces
// ---------------------------------------------------------------------------

/** One research fact, followed by the citation for the source it came from. */
function factLine(fact: ResearchFact): string {
  return withCitation(`- ${escapeInline(fact.text)}`, fact.sourceIndex);
}

/** A list of verbatim notes. Never reworded, never padded. */
function noteLines(notes: string[]): string[] {
  return notes.map((n) => `- ${escapeInline(n)}`);
}

/**
 * One source entry: `n. [title](url) — snippet (publishedDate)`.
 *
 * A non-http(s) URL is written as escaped plain text next to the title, so the
 * reader can still see — and judge — what the pipeline stored, exactly as
 * `PrepDocView`'s `SourceItem` does. The URL is only placed inside `[...](...)`
 * when it is a safe http(s) link; otherwise the title is not bracket-wrapped
 * either, so no renderer can read the pair as a link. Missing parts are omitted,
 * not filled in.
 */
function sourceLine(source: ResearchSource, index: number): string {
  const title = escapeInline(source.title);
  const url = escapeInline(source.url);
  const href = safeHttpUrl(source.url);

  let head: string;
  if (href) {
    head = `[${title.length > 0 ? title : url}](${href})`;
  } else if (title.length > 0) {
    head = `${title} (${url})`;
  } else {
    head = url;
  }

  const parts = [`${index + 1}. ${head}`];
  const snippet = escapeInline(source.snippet);
  if (snippet.length > 0) parts.push(` — ${snippet}`);
  if (source.publishedDate) parts.push(` (${escapeInline(source.publishedDate)})`);
  return parts.join('');
}

/** One piece of evidence quoted by a question. */
function evidenceLine(grounding: QuestionGrounding): string {
  if (grounding.kind === 'resume') {
    return `- From your resume: "${escapeInline(grounding.excerpt)}"`;
  }
  return withCitation(`- "${escapeInline(grounding.excerpt)}"`, grounding.sourceIndex);
}

/**
 * The talking points for one question.
 *
 * A labelled point gets its beat as a bold prefix, matching the HTML page; an
 * unlabelled point (technical and company-fit sets) is a plain bullet.
 */
function pointLines(set: TalkingPointSet): string[] {
  return set.points.map((p) => {
    const star = p.label === null ? undefined : STAR_LABELS[p.label];
    const prefix = star ? `**${star}** ` : '';
    return `- ${prefix}${escapeInline(p.text)}`;
  });
}

/**
 * The indented body of one question: its evidence, then its talking points.
 *
 * Both are omitted when absent, so a generic question with no points renders as
 * the question line alone. Point-level grounding is deliberately not repeated
 * here — it is the same resume excerpt the question already quotes, and inlining
 * it again would triple the length of the document without adding a fact.
 */
function questionBody(question: GeneratedQuestion, set: TalkingPointSet | undefined): string[] {
  const body: string[] = [];
  if (question.grounding.length > 0) {
    body.push(...question.grounding.map(evidenceLine));
  }
  if (set && set.points.length > 0) {
    if (body.length > 0) body.push('');
    body.push('Talking points:');
    body.push('');
    body.push(...pointLines(set));
  }
  return body;
}

/**
 * The research section's stand-in when there is no usable result.
 *
 * `status` and `reason` are closed unions in the type, but a stored row is
 * untrusted JSON, so both are escaped before they are written out.
 */
function researchStatusLine(research: ResearchResult): string {
  const reason = research.reason ? ` (reason: ${escapeInline(research.reason)})` : '';
  return `Research status: ${escapeInline(research.status)}${reason}`;
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/** Legacy v1 document: free-text fields, no research object, no sources. */
function renderV1(content: PrepDocContentV1): string {
  const lines: string[] = [];

  lines.push(
    `# Interview prep: ${escapeInline(content.role)} at ${escapeInline(content.company)}`,
  );

  lines.push('', '## Company research', '');
  const research = content.companyResearch.trim();
  lines.push(research.length > 0 ? escapeInline(research) : 'No company research available.');

  lines.push('', '## Likely questions', '');
  content.questions.forEach((q, i) => lines.push(`${i + 1}. ${escapeInline(q)}`));

  lines.push('', '## Talking points', '');
  for (const point of content.talkingPoints) lines.push(`- ${escapeInline(point)}`);

  lines.push('', '## Resume excerpt', '');
  lines.push(escapeInline(content.resumeExcerpt));

  return lines.join('\n');
}

/** Full v2 document: sourced research, categorized questions, sources. */
function renderV2(content: PrepDocContentV2): string {
  const { research, questions, talkingPoints } = content;
  const lines: string[] = [];

  lines.push(
    `# Interview prep: ${escapeInline(content.role)} at ${escapeInline(content.company)}`,
  );

  const generated = isoDateOnly(content.generatedAt);
  lines.push('', `Generated ${generated ?? escapeInline(content.generatedAt)}`);

  // --- Company & role research ---------------------------------------------
  lines.push('', '## Company & role research', '');

  if (research.status === 'ok') {
    const sections: { heading: string; facts: ResearchFact[] }[] = [
      { heading: 'What they do', facts: research.whatTheyDo },
      { heading: 'Recent news', facts: research.recentInfo },
      { heading: 'Role focus', facts: research.roleFocus },
    ];
    for (const { heading, facts } of sections) {
      if (facts.length === 0) continue;
      lines.push(`### ${heading}`, '');
      lines.push(...facts.map(factLine));
      lines.push('');
    }
  } else {
    // The notes below ARE the content for a non-ok result. Nothing is
    // substituted for them.
    lines.push(researchStatusLine(research), '');
  }

  if (research.notes.length > 0) {
    lines.push('Notes:', '');
    lines.push(...noteLines(research.notes));
    lines.push('');
  }

  // --- Questions ------------------------------------------------------------
  lines.push('## Questions', '');

  // A set is matched to a question by its index in `questions.questions`, exactly
  // as `PrepDocView` matches it. A set that does not line up is never shown.
  const setByQuestionIndex = new Map<number, TalkingPointSet>();
  for (const set of talkingPoints.sets) {
    setByQuestionIndex.set(set.questionIndex, set);
  }

  for (const { key, heading } of CATEGORY_ORDER) {
    const items = questions.questions
      .map((q, index) => ({ q, index }))
      .filter(({ q }) => q.category === key);
    if (items.length === 0) continue;

    lines.push(`### ${heading}`, '');
    items.forEach(({ q, index }, position) => {
      lines.push(`${position + 1}. ${escapeInline(q.text)}`);
      const body = questionBody(q, setByQuestionIndex.get(index));
      if (body.length > 0) {
        lines.push('');
        for (const line of body) lines.push(line.length > 0 ? `${INDENT}${line}` : '');
      }
      lines.push('');
    });
  }

  const generationNotes = [...questions.notes, ...talkingPoints.notes];
  if (generationNotes.length > 0) {
    lines.push('Generation notes:', '');
    lines.push(...noteLines(generationNotes));
    lines.push('');
  }

  // --- Sources --------------------------------------------------------------
  lines.push('## Sources', '');
  if (research.sources.length === 0) {
    lines.push(NO_SOURCES_MESSAGE);
  } else {
    research.sources.forEach((source, i) => lines.push(sourceLine(source, i)));
  }

  return lines.join('\n');
}

/**
 * Render a stored prep doc as markdown.
 *
 * Pure: same input, same output, no side effects. Handles every version this app
 * has ever written, so a share link minted before WAY-124 still resolves.
 */
export function prepDocToMarkdown(content: PrepDocContent): string {
  const body = content.version === 2 ? renderV2(content) : renderV1(content);
  // Collapse the blank lines the per-section pushes can leave behind, and end
  // the document with exactly one newline.
  return `${body.replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}
