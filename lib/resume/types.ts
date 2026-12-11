/**
 * Types for resume intake.
 *
 * Resume content is runtime input only, held in the response body and in the
 * browser's React state — never persisted server-side. See
 * `docs/resume-handling.md` and PRD section "v1 scope" item 6.
 */

/** How the resume reached the server. */
export type ResumeSource = 'paste' | 'file';

/** Successful intake: extracted plain text plus non-content metadata. */
export interface ResumeIntakeResult {
  /** Extracted resume text. Never logged, never written to disk. */
  text: string;
  /** Whether the text arrived pasted or as an uploaded file. */
  source: ResumeSource;
  /** Size of the uploaded file in bytes; 0 for a paste. */
  bytes: number;
  /** Length of `text` in characters. */
  characters: number;
  /** Page count, for PDF input only. */
  pages?: number;
}

/** A failure to accept a resume, with a client-safe code and message. */
export interface ResumeIntakeError {
  /** Stable machine-readable code. Never derived from an exception message. */
  error: string;
  /** Human-readable, content-free explanation. */
  message: string;
}

/** What `extractResumeText` returns — the result fields it can know. */
export interface ExtractedResume {
  text: string;
  bytes: number;
  characters: number;
  pages?: number;
}
