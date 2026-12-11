/**
 * Resume intake limits and format constants.
 *
 * Resume content is runtime input only: accepted at request time, used to
 * generate output, and never persisted, committed, or logged in plaintext.
 * See `docs/resume-handling.md` and PRD section "v1 scope" item 6.
 */

/**
 * Hard ceiling on an uploaded resume file.
 *
 * Kept below Vercel's 4.5 MB request body cap so an oversized upload is
 * rejected by *our* handler with a clear 413 rather than by the platform with
 * an opaque `FUNCTION_PAYLOAD_TOO_LARGE`.
 *
 * Source: https://vercel.com/docs/functions/limitations (default request body
 * limit 4.5 MB; reaching 20 MiB requires opt-in Public Beta config).
 */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Hard ceiling on extracted resume text length, in characters. Pasted text
 * has no byte cap of its own (it is JSON in the body), so it is bounded here.
 */
export const MAX_RESUME_CHARS = 400_000;

/** PDF files begin with these bytes, whatever their extension claims. */
export const PDF_MAGIC_BYTES = '%PDF-';

/**
 * MIME types the client may declare. The declared type is only a hint: format
 * is decided by sniffing the file's own bytes (see `extract.ts`), never by the
 * client-supplied `Content-Type`.
 */
export const ALLOWED_MIME_TYPES = [
  'text/plain',
  'application/pdf',
] as const;
