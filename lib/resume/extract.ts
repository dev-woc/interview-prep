/**
 * Resume text extraction: uploaded bytes (or pasted text) in, plain text out.
 *
 * Privacy contract (PRD section "Data sources": resume is "not logged in
 * plaintext"; PRD section "Risks" → "Resume leakage"):
 *
 * - This module never calls `console` (enforced by ESLint), never touches the
 *   filesystem, and holds no module-level state — nothing here outlives the
 *   request.
 * - Format is decided by sniffing the file's own leading bytes, never by the
 *   filename extension or the client-supplied `Content-Type`. Both of those
 *   are attacker-controlled strings, and acting on them is how you end up
 *   passing `text/plain` to a parser (or a `.pdf` name to a text decoder).
 * - Errors leave as an `unknown` value that is never interpolated into a
 *   message: PDF.js exceptions can quote bytes from the stream they choked on,
 *   which is resume content.
 */

import { extractText } from 'unpdf';
import {
  MAX_RESUME_CHARS,
  PDF_MAGIC_BYTES,
} from './constants';
import type { ExtractedResume } from './types';

/** Error codes this module can raise. Stable and content-free. */
export type ExtractErrorCode =
  | 'unsupported_type'
  | 'no_text_layer'
  | 'too_large'
  | 'unreadable';

/** Thrown for every rejection; never carries resume content in `message`. */
export class ResumeExtractError extends Error {
  readonly code: ExtractErrorCode;

  constructor(code: ExtractErrorCode, message: string) {
    super(message);
    this.name = 'ResumeExtractError';
    this.code = code;
  }
}

function startsWithPdfMagic(bytes: Uint8Array): boolean {
  const magic = PDF_MAGIC_BYTES;
  if (bytes.byteLength < magic.length) return false;
  for (let i = 0; i < magic.length; i += 1) {
    if (bytes[i] !== magic.charCodeAt(i)) return false;
  }
  return true;
}

/** Decode as UTF-8, dropping a leading byte-order mark if present. */
function decodeText(bytes: Uint8Array): string {
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * Normalize text on its way out of this module.
 *
 * Newlines are collapsed to `\n`. This is not cosmetic: `multipart/form-data`
 * normalizes line breaks to CRLF on the wire, while a JSON body carries `\n`
 * through untouched, and a `.txt` file written on Windows has CRLF. Without
 * this, the *same* pasted resume would produce different text and a different
 * `characters` count depending on which transport the browser picked, and
 * downstream milestones would see inconsistent input for identical user
 * actions. CRLF is also noise for the line-oriented consumers of this text.
 */
function finalizeText(raw: string): string {
  return raw.replace(/\r\n?/g, '\n').trim();
}

/**
 * Extract plain text from an uploaded resume file.
 *
 * @param bytes Raw file bytes. A fresh copy is handed to PDF.js on every call,
 *   because PDF.js takes ownership of the buffer it is given — reusing one
 *   `Uint8Array` across calls would be a use-after-transfer.
 * @returns The extracted text plus non-content metadata.
 * @throws {ResumeExtractError} With a stable `code`; never leaks parser text.
 */
export async function extractResumeText(
  bytes: Uint8Array,
): Promise<ExtractedResume> {
  if (bytes.byteLength === 0) {
    throw new ResumeExtractError('unreadable', 'The uploaded file is empty.');
  }

  if (!startsWithPdfMagic(bytes)) {
    // Not a PDF by its own bytes. In v1 the only other accepted upload is a
    // plain-text resume; anything else is rejected rather than guessed at.
    // (PRD section "Out of scope (v1)": no OCR, no parsing beyond plain
    // text/PDF text extraction.)
    const looksBinary = bytes.subarray(0, 8192).includes(0);
    if (looksBinary) {
      throw new ResumeExtractError(
        'unsupported_type',
        'Unsupported file type. Upload a .txt or .pdf resume.',
      );
    }
    const text = finalizeText(decodeText(bytes));
    assertWithinCharLimit(text);
    return { text, bytes: bytes.byteLength, characters: text.length };
  }

  // Hand PDF.js a fresh copy. It takes ownership of the binary data it is
  // given ("it works for one call only" per the unpdf README), so the caller's
  // array must not be reused across calls.
  const pdfBytes = Uint8Array.from(bytes);
  let totalPages: number;
  let text: string | string[];
  try {
    ({ totalPages, text } = await extractText(pdfBytes, { mergePages: true }));
  } catch {
    // Deliberately swallow the cause: PDF.js messages can quote stream bytes.
    throw new ResumeExtractError(
      'unreadable',
      'That file could not be read as a PDF.',
    );
  }

  const merged = Array.isArray(text) ? text.join('\n') : text;
  const trimmed = finalizeText(merged);

  if (trimmed.length === 0) {
    // A scanned or image-only resume has no text layer. OCR is explicitly out
    // of scope for v1 (PRD section "Out of scope (v1)"), so this is a clean
    // 422 rather than a silent empty success.
    throw new ResumeExtractError(
      'no_text_layer',
      'No text layer found in that PDF; OCR is not supported in v1. Paste your resume text instead.',
    );
  }

  assertWithinCharLimit(trimmed);
  return {
    text: trimmed,
    bytes: bytes.byteLength,
    characters: trimmed.length,
    pages: totalPages,
  };
}

/** Normalize pasted text through the same bounds as an extracted file. */
export function normalizePastedText(raw: string): ExtractedResume {
  const text = finalizeText(raw);
  assertWithinCharLimit(text);
  return { text, bytes: 0, characters: text.length };
}

function assertWithinCharLimit(text: string): void {
  if (text.length > MAX_RESUME_CHARS) {
    throw new ResumeExtractError(
      'too_large',
      'That resume is too long to process.',
    );
  }
}
