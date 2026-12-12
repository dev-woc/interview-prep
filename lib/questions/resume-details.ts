/**
 * Extractive resume parsing for the question generator (WAY-122).
 *
 * Every value this module returns is a literal substring of the resume text it was
 * given. That is deliberate and load-bearing: the generator quotes these values
 * back to the candidate inside a question ("You wrote \"...\""), so a paraphrase —
 * or a word the resume never contained — would be a fabricated claim about a real
 * person's history.
 *
 * Resume text is never logged: this file makes no `console` call, and
 * `lib/questions/**` is covered by the `no-console` ESLint override in
 * eslint.config.mjs. `lib/resume/safe-log.ts` is the one sanctioned logger in this
 * repo, and it cannot carry text even if a call site wanted it to.
 */

/** What `extractResumeDetails` knows about a resume. */
export interface ResumeDetails {
  /** Quantified claims (a digit, `%` or `$`), verbatim, in document order. */
  achievements: string[];
  /** Recognised tools/languages, in the resume's own casing and order. */
  skills: string[];
  /** Non-quantified resume lines, used as the behavioral fallback. */
  experienceLines: string[];
}

/**
 * The technical vocabulary we are willing to name in a question.
 *
 * Kept as a fixed list rather than a heuristic so the generator can only ever say a
 * candidate "used TypeScript" when the string "TypeScript" is literally in their
 * resume.
 */
export const TECH_TERMS: readonly string[] = [
  // Languages
  'TypeScript',
  'JavaScript',
  'Python',
  'Java',
  'C++',
  'C#',
  'Kotlin',
  'Scala',
  'Golang',
  'Ruby',
  'PHP',
  'Swift',
  'Rust',
  // Data stores and query languages
  'SQL',
  'Postgres',
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'Redis',
  'Snowflake',
  'GraphQL',
  // Web and UI
  'HTML',
  'CSS',
  'React',
  'Next.js',
  'Vue',
  'Angular',
  'Svelte',
  'Tailwind',
  'Redux',
  'Node.js',
  'Express',
  'REST',
  // Backend frameworks and platforms
  'Django',
  'Flask',
  'Rails',
  'Spring',
  'Docker',
  'Kubernetes',
  'Terraform',
  'AWS',
  'Azure',
  'GCP',
  'Linux',
  'Git',
  'GitHub',
  'Bash',
  // Data / ML tooling
  'Kafka',
  'Airflow',
  'Spark',
  'Pandas',
  'PyTorch',
  'TensorFlow',
  'Tableau',
  'Excel',
];

/**
 * Terms that are also ordinary English words, so a case-insensitive match would
 * fire on prose ("we excel at...", "a swift turnaround", "react to incidents").
 * These are matched with the resume's exact casing instead. Everything else is
 * matched case-insensitively, and the resume's own casing is always what gets
 * returned.
 */
const CASE_SENSITIVE_TERMS = new Set([
  'Angular',
  'Bash',
  'Excel',
  'Express',
  'REST',
  'Rails',
  'React',
  'Rust',
  'Spark',
  'Spring',
  'Svelte',
  'Swift',
]);

/** Longest resume excerpt quoted in a question, cut on a word boundary. */
const MAX_EXCERPT_CHARS = 160;

const MAX_ACHIEVEMENTS = 8;
const MAX_SKILLS = 12;
const MAX_EXPERIENCE_LINES = 8;

/** Shortest candidate worth quoting; below this it is a heading, not a claim. */
const MIN_CANDIDATE_CHARS = 12;

/** A claim needs at least this many words, so "2019 - 2021" cannot qualify. */
const MIN_CANDIDATE_WORDS = 3;

const QUANTITY = /[\d%$]/;
const LETTER = /\p{L}/u;
const BULLET_CHARS = '-*•·–—';
const BULLET_LINE = /^[-*•·–—]/;
const SENTENCE_BREAK = /(?<=[.!?;])\s+/;

/**
 * Trim a candidate and remove leading bullet glyphs.
 *
 * Only the *edges* are touched — leading glyphs and surrounding whitespace — so
 * the result is still one contiguous run of the original text and therefore still
 * a substring of the resume. A hyphen in the middle ("2021 - Present") is left
 * alone.
 */
function stripEdges(value: string): string {
  let out = value.trim();
  while (out.length > 0 && BULLET_CHARS.includes(out.charAt(0))) {
    out = out.slice(1).trimStart();
  }
  return out.trimEnd();
}

/** Cut to `MAX_EXCERPT_CHARS` on a word boundary; the result stays a substring. */
function clampExcerpt(value: string): string {
  if (value.length <= MAX_EXCERPT_CHARS) return value;
  const window = value.slice(0, MAX_EXCERPT_CHARS);
  const lastSpace = window.lastIndexOf(' ');
  const cut = lastSpace > 0 ? window.slice(0, lastSpace) : window;
  return cut.trimEnd();
}

function wordCount(value: string): number {
  return value.split(/\s+/).filter((word) => word.length > 0).length;
}

/** A candidate worth quoting: long enough, wordy enough, and containing letters. */
function isUsable(value: string): boolean {
  return value.length >= MIN_CANDIDATE_CHARS && wordCount(value) >= MIN_CANDIDATE_WORDS && LETTER.test(value);
}

function hasQuantity(value: string): boolean {
  return QUANTITY.test(value);
}

/** Dedupe key. Case- and whitespace-insensitive, so near-identical lines collapse. */
function dedupeKey(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function dedupeCap(values: readonly string[], cap: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (out.length >= cap) break;
    const key = dedupeKey(value);
    if (key.length === 0 || seen.has(key)) continue;
    seen.add(key);
    out.push(value);
  }
  return out;
}

/**
 * The lines to read claims from.
 *
 * Extractors disagree about bullets: a PDF often keeps `-`/`•`, but a pasted
 * resume may keep the glyphs while a plain-text export loses them and leaves one
 * claim per line. If bullet glyphs survived we trust them, which keeps headers,
 * contact lines and date ranges out of the pool; if none survived we take every
 * non-empty line instead.
 */
function candidateLines(text: string): string[] {
  const lines = text.split(/\r\n|\r|\n/);
  const bullets = lines.filter((line) => BULLET_LINE.test(line.trim()));
  return bullets.length > 0 ? bullets : lines.filter((line) => line.trim().length > 0);
}

/** Bullet line -> sentences -> edge-stripped candidates, in document order. */
function splitCandidates(text: string): string[] {
  const out: string[] = [];
  for (const line of candidateLines(text)) {
    for (const sentence of line.split(SENTENCE_BREAK)) {
      const cleaned = stripEdges(sentence);
      if (cleaned.length > 0) out.push(cleaned);
    }
  }
  return out;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Whole-term match. The lookarounds replace `\b`, which behaves badly for terms
 * ending in `+`, `#` or `.`: they stop "C" from matching inside "C++", stop "Java"
 * from matching inside "JavaScript", and stop "Git" from matching inside "GitHub".
 */
function termPattern(term: string): RegExp {
  const escaped = escapeRegExp(term);
  const flags = CASE_SENSITIVE_TERMS.has(term) ? 'u' : 'iu';
  return new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_+#])`, flags);
}

/**
 * Slice recognised tools out of the resume, in the resume's own casing and order.
 * The returned string is `match[0]` — taken from the input, never retyped.
 */
function findSkills(text: string): string[] {
  const matches: { index: number; value: string }[] = [];
  const seen = new Set<string>();

  for (const term of TECH_TERMS) {
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    const match = termPattern(term).exec(text);
    if (!match) continue;
    seen.add(key);
    matches.push({ index: match.index, value: match[0] });
  }

  matches.sort((a, b) => a.index - b.index);
  return matches.slice(0, MAX_SKILLS).map((match) => match.value);
}

/**
 * Pull the quotable parts out of resume text.
 *
 * @param text extracted resume text. Never logged and never persisted.
 */
export function extractResumeDetails(text: string): ResumeDetails {
  const source = typeof text === 'string' ? text : '';
  const clamped = splitCandidates(source).filter(isUsable).map(clampExcerpt);

  const achievements = dedupeCap(
    clamped.filter((candidate) => hasQuantity(candidate)),
    MAX_ACHIEVEMENTS,
  );
  const achievementKeys = new Set(achievements.map(dedupeKey));

  // Non-quantified lines are the behavioral fallback: a bullet that failed the
  // recall gate ("Mentored two junior engineers") still makes a fair STAR prompt,
  // while a bullet already used as an achievement must not be asked twice.
  const experienceLines = dedupeCap(
    clamped.filter(
      (candidate) => !hasQuantity(candidate) && !achievementKeys.has(dedupeKey(candidate)),
    ),
    MAX_EXPERIENCE_LINES,
  );

  return { achievements, skills: findSkills(source), experienceLines };
}

// ---------------------------------------------------------------------------
// Talking-point helpers (WAY-123)
// ---------------------------------------------------------------------------

/**
 * A numeric token: an optional currency symbol, digits (with thousands
 * separators), an optional decimal part, an optional magnitude suffix and an
 * optional percent sign. `match[0]` is sliced from the input, so the metric a
 * talking point quotes is always verbatim.
 */
const NUMERIC_TOKEN = /[$€£]?\d[\d,]*(?:\.\d+)?[KkMm]?%?/;

/**
 * Words that occur in a date range rather than in a name: the months and the
 * open-ended markers. Stripped along with everything that is not a letter, they
 * leave a date line with nothing behind.
 */
const DATE_WORDS =
  /\b(?:jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december|present|current|now)\b/gi;

const NON_LETTER_RUN = /[^\p{L}]+/gu;

/**
 * A date range ("Jan 2020 – Present", "2018 - 2021"), which is a point in time
 * rather than the place someone worked, so it must not be quoted as an employer.
 */
function isDateLine(line: string): boolean {
  return !LETTER.test(line.replace(DATE_WORDS, '').replace(NON_LETTER_RUN, ''));
}

/**
 * The heading a bullet sits under — the employer line a quoted achievement
 * belongs to.
 *
 * Behavioral STAR prompts need a "where were you" beat, and the resume already
 * answers it: the non-bullet line immediately above the bullet. Blank lines have
 * no letters and are skipped, as are all-caps section headers (`EXPERIENCE`), which
 * name a part of the document rather than a part of someone's history. Anything
 * returned is a trimmed line of the input and therefore still a literal substring
 * of the resume.
 *
 * Two further guards keep the answer honest. A resume with no bullet glyphs at all
 * gets `null` rather than a heading: nothing establishes that its lines are claims
 * under a heading, so the line above one is simply the previous claim. And a date
 * line ("Jan 2020 – Present") says when, not where, so the search continues past it
 * to the employer line it sits beside.
 *
 * @returns the heading, or `null` when nothing above the excerpt qualifies.
 */
export function findContextHeading(text: string, excerpt: string): string | null {
  const source = typeof text === 'string' ? text : '';
  const needle = typeof excerpt === 'string' ? excerpt : '';
  if (needle.length === 0) return null;

  const lines = source.split(/\r\n|\r|\n/);
  // No bullets means no bullet to head. In plain text the line above a claim is
  // just the previous claim, and quoting it as the employer would be a claim the
  // resume never made.
  if (!lines.some((line) => BULLET_LINE.test(line.trim()))) return null;

  const held = lines.findIndex((line) => line.includes(needle));
  if (held < 0) return null;

  for (let index = held - 1; index >= 0; index -= 1) {
    const line = lines[index].trim();
    if (BULLET_LINE.test(line)) continue;
    if (!LETTER.test(line)) continue;
    // An all-caps line is a section header ("EXPERIENCE", "SKILLS"), not an
    // employer: it names a part of the document, not a part of the candidate's
    // history.
    if (line === line.toUpperCase()) continue;
    if (isDateLine(line)) continue;
    return line;
  }
  return null;
}

/**
 * The first numeric token in an excerpt, copied exactly (`40%`, `18`, `$1.2M`).
 *
 * The first number in a bullet is often not the one worth talking about: a year
 * ("Joined in 2021 and onboarded 12 clients") or a headcount is a detail, while the
 * outcome is what a STAR Result beat needs. Tokens carrying a currency sign, a
 * magnitude suffix or a percent sign are therefore preferred; failing that, a token
 * a result word points at ("cutting failed runs by 60%"); failing that, the first
 * plain number. Bare four-digit years are never returned, because "2021" is when
 * something happened, not how much it changed.
 *
 * @returns the metric, or `null` when the excerpt records no usable number.
 */
export function findMetric(excerpt: string): string | null {
  const match = metricMatch(typeof excerpt === 'string' ? excerpt : '');
  return match === null ? null : match.value;
}

/** The token that decides an excerpt's Result beat, with where it sits in the text. */
type MetricMatch = { value: string; index: number };

/** A bare four-digit year: a point in time, never a result. */
const BARE_YEAR = /^(?:19|20)\d{2}$/;

/** A token whose own shape marks it as a quantity rather than a date or an index. */
function isFlourished(value: string): boolean {
  return /^[$€£]/.test(value) || /[KkMm]$/.test(value) || value.endsWith('%');
}

/**
 * The word immediately before a token that marks it as the outcome of the bullet —
 * "cutting failed runs by 60%", "reduced spend to 12K".
 */
function followsOutcomeWord(text: string, index: number): boolean {
  return /(?:^|\s)(?:by|to|cutting)\s$/i.test(text.slice(0, index));
}

/**
 * Every numeric token in `excerpt`, in document order, with trailing commas
 * trimmed so the token stays a contiguous substring of the text it came from.
 */
function metricMatches(excerpt: string): MetricMatch[] {
  const pattern = new RegExp(NUMERIC_TOKEN.source, 'g');
  const out: MetricMatch[] = [];
  let match: RegExpExecArray | null = pattern.exec(excerpt);
  while (match !== null) {
    const value = match[0].replace(/,+$/, '');
    if (value.length > 0) out.push({ value, index: match.index });
    match = pattern.exec(excerpt);
  }
  return out;
}

/** The metric to quote, or `null`. See `findMetric` for the preference order. */
function metricMatch(excerpt: string): MetricMatch | null {
  const eligible = metricMatches(excerpt).filter(({ value }) => !BARE_YEAR.test(value));
  if (eligible.length === 0) return null;
  return (
    eligible.find(({ value }) => isFlourished(value)) ??
    eligible.find(({ index }) => followsOutcomeWord(excerpt, index)) ??
    eligible[0]
  );
}

/**
 * The clause of an excerpt that states its outcome — the run of text from just
 * after the last `", "`/`"; "` before the metric up to the end of the metric.
 *
 * A Result beat should quote what changed, not everything the bullet claims, and it
 * must never repeat the Action beat's quote. Slicing the tail off the bullet gives
 * that: `"Migrated 18 batch jobs …, cutting failed runs by 60%"` yields
 * `"cutting failed runs by 60%"`, and a bullet with no such break yields the whole
 * sentence up to its number. The returned string is a contiguous slice of the input
 * and therefore still a verbatim substring of the resume.
 *
 * @returns the outcome clause, or `null` when the excerpt records no usable metric.
 */
export function outcomeClause(excerpt: string): string | null {
  const source = typeof excerpt === 'string' ? excerpt : '';
  const match = metricMatch(source);
  if (match === null) return null;

  const end = match.index + match.value.length;
  const before = source.slice(0, match.index);
  const breaks = [before.lastIndexOf(', '), before.lastIndexOf('; ')].filter((index) => index >= 0);
  const start = breaks.length > 0 ? Math.max(...breaks) + 2 : 0;
  const clause = source.slice(start, end).trim();
  return clause.length > 0 ? clause : null;
}

/**
 * The clause an excerpt opens with — everything before its first `", "`.
 *
 * With the outcome quoted in the Result beat, this is what is left for the Task
 * beat: `"Migrated 18 batch jobs from cron to a queue-backed scheduler, cutting
 * failed runs by 60%"` opens with the job that was asked for. A bullet that starts
 * with its outcome ("Reduced API latency by 40% by adding a caching layer") has no
 * such opening, and `null` says so rather than quoting a half-sentence. The result
 * is a trimmed slice of the input and therefore still a literal substring.
 *
 * @returns the leading clause, or `null` when there is none worth quoting.
 */
export function leadingClause(excerpt: string): string | null {
  const source = typeof excerpt === 'string' ? excerpt : '';
  const breakIndex = source.indexOf(', ');
  if (breakIndex < 0) return null;

  const clause = source.slice(0, breakIndex).trim();
  if (clause.length === 0 || clause === source.trim()) return null;
  if (!isUsable(clause)) return null;
  // The opening is only a Task beat if the outcome comes after it; otherwise it is
  // the whole claim and the Result beat has nothing of its own to quote.
  const outcome = outcomeClause(source);
  if (outcome === null || source.indexOf(outcome) <= breakIndex) return null;
  return clause;
}

/**
 * The other bullets in the block the excerpt's own bullet belongs to — from the
 * bullet above the block's heading down to the last bullet before a non-bullet line.
 *
 * A bullet often holds a result without saying what was asked for, and the honest
 * way to prompt for the missing half is with the candidate's own neighbouring
 * claim rather than an invented one. Each sibling goes through the same
 * `stripEdges` → `isUsable` → `clampExcerpt` pipeline the rest of this module uses,
 * so every returned string is a literal substring of the resume.
 *
 * @returns sibling excerpts in document order, or `[]` when there are none.
 */
export function siblingBullets(text: string, excerpt: string): string[] {
  const source = typeof text === 'string' ? text : '';
  const needle = typeof excerpt === 'string' ? excerpt : '';
  if (needle.length === 0) return [];

  const lines = source.split(/\r\n|\r|\n/);
  // With no bullet glyphs there is no block to read neighbours from.
  if (!lines.some((line) => BULLET_LINE.test(line.trim()))) return [];

  const held = lines.findIndex((line) => line.includes(needle));
  if (held < 0) return [];
  // The excerpt must itself be a bullet; a line that is not one has no siblings.
  if (!BULLET_LINE.test(lines[held].trim())) return [];

  let start = held;
  while (start > 0 && BULLET_LINE.test(lines[start - 1].trim())) start -= 1;
  let end = held;
  while (end + 1 < lines.length && BULLET_LINE.test(lines[end + 1].trim())) end += 1;

  const anchorKey = dedupeKey(needle);
  const seen = new Set<string>();
  const out: string[] = [];
  for (let index = start; index <= end; index += 1) {
    if (index === held) continue;
    const candidate = clampExcerpt(stripEdges(lines[index]));
    if (!isUsable(candidate)) continue;
    const key = dedupeKey(candidate);
    // The excerpt's own line is skipped above; this catches a line that repeats the
    // same claim in a different spelling.
    if (key === anchorKey || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out;
}

/**
 * The quotable bullets that mention `term`, matched whole-term exactly as
 * `findSkills` matches a tool — the same `termPattern`, the same `splitCandidates`
 * pool, the same usability gate and the same clamp, so a talking point quotes the
 * same run of characters a question would.
 *
 * @returns de-duplicated, clamped excerpts in document order.
 */
export function linesMentioning(text: string, term: string): string[] {
  const source = typeof text === 'string' ? text : '';
  const needle = typeof term === 'string' ? term.trim() : '';
  // An empty term would match every candidate through the lookarounds, so it is
  // rejected rather than treated as "mentions everything".
  if (needle.length === 0) return [];

  const pattern = termPattern(needle);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const candidate of splitCandidates(source)) {
    if (!isUsable(candidate)) continue;
    if (!pattern.test(candidate)) continue;
    const excerpt = clampExcerpt(candidate);
    if (seen.has(excerpt)) continue;
    seen.add(excerpt);
    out.push(excerpt);
  }
  return out;
}
