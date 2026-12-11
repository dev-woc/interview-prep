/**
 * The single sanctioned logger for the resume intake path.
 *
 * Everything else under `lib/resume/**`, `app/api/resume/**`, and
 * `app/resume/**` is forbidden from calling `console` by an ESLint
 * `no-console: 'error'` override (see `eslint.config.mjs`); this file is the
 * one ignore entry. The point is that the *shape* of a log line is fixed here,
 * so no call site can silently widen it into something that carries resume
 * content.
 *
 * Safe by construction: the signature accepts only a closed struct of scalars.
 * There is no overload, no rest parameter, and no `unknown`/`object` field, so
 * a caller cannot pass text, a `Buffer`, a `File`, or a filename even by
 * accident. Filenames are treated as content and are never logged — they
 * routinely contain a person's full name.
 *
 * This mirrors PRD section "Risks" → "Resume leakage" (any bug that logs,
 * caches, or commits raw resume text is a privacy problem for the candidate)
 * and PRD section "Data sources" (resume is "not logged in plaintext").
 */

/** The only fields any intake log line may carry. */
export interface ResumeLogEvent {
  /** What happened, e.g. `resume.intake.rejected`. A fixed literal, not data. */
  event: string;
  /** Upload size in bytes, or 0 for a paste. */
  bytes?: number;
  /** Extracted text length in characters. */
  characters?: number;
  /** PDF page count, when known. */
  pages?: number;
  /** Stable error code, e.g. `unsupported_type`. Never an exception message. */
  errorCode?: string;
}

/**
 * Emit one structured intake log line.
 *
 * Never pass a raw `error.message`: PDF.js messages can quote bytes from the
 * stream they failed to parse, which is resume content. Always map the failure
 * to a fixed `errorCode` first.
 */
export function logResumeEvent(entry: ResumeLogEvent): void {
  // No eslint-disable needed here: this file is the one ignore entry in the
  // `no-console` override in eslint.config.mjs, so the rule is off for it.
  console.info(
    JSON.stringify({
      scope: 'resume',
      event: entry.event,
      bytes: entry.bytes,
      characters: entry.characters,
      pages: entry.pages,
      errorCode: entry.errorCode,
    }),
  );
}
