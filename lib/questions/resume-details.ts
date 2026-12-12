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
 * @returns the heading, or `null` when nothing above the excerpt qualifies.
 */
export function findContextHeading(text: string, excerpt: string): string | null {
  const source = typeof text === 'string' ? text : '';
  const needle = typeof excerpt === 'string' ? excerpt : '';
  if (needle.length === 0) return null;

  const lines = source.split(/\r\n|\r|\n/);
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
    return line;
  }
  return null;
}

/**
 * The first numeric token in an excerpt, copied exactly (`40%`, `18`, `$1.2M`).
 *
 * @returns the metric, or `null` when the excerpt records no number at all.
 */
export function findMetric(excerpt: string): string | null {
  const source = typeof excerpt === 'string' ? excerpt : '';
  const match = NUMERIC_TOKEN.exec(source);
  return match ? match[0] : null;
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
