/**
 * `POST /api/resume` — resume intake.
 *
 * Accepts a resume either pasted as text or uploaded as a `.txt`/`.pdf` file
 * and returns the extracted plain text in the response body.
 *
 * ## The server is stateless for resume content
 *
 * This handler retains nothing. There is no module-level `Map`, no temp file,
 * no database write, no cache. It validates, extracts, and hands the text
 * straight back in the response. The client holds it in React state for the
 * session, and downstream milestones re-send it per request.
 *
 * That is the only version of "never persisted" that has no eviction bug: on
 * Vercel, in-memory state is neither durable nor reliably shared across
 * invocations, so a "keep it in a global for later" cache would be a leak
 * waiting to happen. Request-time data only, per PRD section "v1 scope" item 6
 * and section "Data sources".
 *
 * ## Why nothing content-bearing ends up in a URL or a log
 *
 * No query parameter, no path segment, and no `redirect()` ever carries resume
 * text. Next.js dev and production request logs record method + path + status,
 * so anything in the URL is logged by the platform whether or not this file
 * logs it. For the same reason the only thing this handler emits is a fixed
 * struct of scalars via `logResumeEvent` — see `lib/resume/safe-log.ts`.
 *
 * Errors are mapped to stable codes. An exception message is never returned to
 * the client or written to a log: PDF.js exceptions can quote bytes from the
 * stream that failed to parse, which is resume content.
 *
 * See `docs/resume-handling.md`.
 */

import { MAX_UPLOAD_BYTES } from '@/lib/resume/constants';
import {
  extractResumeText,
  normalizePastedText,
  ResumeExtractError,
  type ExtractErrorCode,
} from '@/lib/resume/extract';
import { logResumeEvent } from '@/lib/resume/safe-log';
import type {
  ResumeIntakeError,
  ResumeIntakeResult,
} from '@/lib/resume/types';

/**
 * Node.js runtime, set explicitly. The PDF parser needs Node APIs and is not
 * viable on the Edge runtime, so this is pinned rather than left to the
 * default (which is `'nodejs'` today but is a default, not a promise).
 *
 * Note: if `cacheComponents` is ever enabled, this export must be removed —
 * Cache Components does not support the `runtime` route segment config.
 * Source: node_modules/next/dist/docs/app/api-reference/file-conventions/route-segment-config/runtime.md
 */
export const runtime = 'nodejs';

/** `no-store` on every response, success or failure: never cache this body. */
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store' } as const;

function errorResponse(
  status: number,
  code: string,
  message: string,
): Response {
  const body: ResumeIntakeError = { error: code, message };
  return Response.json(body, { status, headers: NO_STORE_HEADERS });
}

/** HTTP status for each extraction failure. */
const STATUS_BY_CODE: Record<ExtractErrorCode, number> = {
  unsupported_type: 415,
  no_text_layer: 422,
  too_large: 413,
  unreadable: 400,
};

function fromExtractError(error: ResumeExtractError): Response {
  return errorResponse(
    STATUS_BY_CODE[error.code] ?? 400,
    error.code,
    // Our own fixed string, not a parser message.
    error.message,
  );
}

function ok(result: ResumeIntakeResult): Response {
  logResumeEvent({
    event: 'resume.intake.accepted',
    bytes: result.bytes,
    characters: result.characters,
    pages: result.pages,
  });
  return Response.json(result, { headers: NO_STORE_HEADERS });
}

/** Read a resume from a `multipart/form-data` body. */
async function readMultipart(request: Request): Promise<Response> {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, 'malformed_body', 'That request body could not be read.');
  }

  const rawText = form.get('text');
  if (typeof rawText === 'string' && rawText.trim().length > 0) {
    const pasted = normalizePastedText(rawText);
    return ok({ ...pasted, source: 'paste' });
  }

  const file = form.get('file');
  if (!(file instanceof File)) {
    return errorResponse(
      400,
      'empty_input',
      'Provide resume text or a .txt/.pdf file.',
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    logResumeEvent({ event: 'resume.intake.rejected', bytes: file.size, errorCode: 'too_large' });
    return errorResponse(413, 'too_large', 'That file is too large; the limit is 4 MB.');
  }

  // Deliberately ignore `file.type` and `file.name`: both are client-supplied
  // and untrusted. The file's own leading bytes decide the format.
  const bytes = new Uint8Array(await file.arrayBuffer());
  const extracted = await extractResumeText(bytes);
  return ok({ ...extracted, source: 'file' });
}

/** Read a resume from an `application/json` body of shape `{ "text": "..." }`. */
async function readJson(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return errorResponse(400, 'malformed_body', 'That request body could not be read.');
  }

  const rawText =
    typeof payload === 'object' && payload !== null && 'text' in payload
      ? (payload as { text: unknown }).text
      : undefined;

  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    return errorResponse(400, 'empty_input', 'Provide resume text to continue.');
  }

  const pasted = normalizePastedText(rawText);
  return ok({ ...pasted, source: 'paste' });
}

export async function POST(request: Request): Promise<Response> {
  const contentType = request.headers.get('content-type') ?? '';

  try {
    if (contentType.includes('multipart/form-data')) {
      return await readMultipart(request);
    }
    if (contentType.includes('application/json')) {
      return await readJson(request);
    }
    return errorResponse(
      415,
      'unsupported_type',
      'Send the resume as application/json or multipart/form-data.',
    );
  } catch (error) {
    if (error instanceof ResumeExtractError) {
      logResumeEvent({
        event: 'resume.intake.rejected',
        errorCode: error.code,
      });
      return fromExtractError(error);
    }
    // Unexpected failure: report a fixed code, and log nothing derived from the
    // error value. No `error.message` goes to the client or to the log.
    logResumeEvent({ event: 'resume.intake.failed', errorCode: 'internal_error' });
    return errorResponse(
      500,
      'internal_error',
      'That resume could not be processed.',
    );
  }
}
