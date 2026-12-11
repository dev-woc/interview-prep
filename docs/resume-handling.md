# Resume handling

How this app accepts, uses, and (does not) keep resume content.

The short version: **a resume is request-time data only.** It arrives in a
request body, is used to produce output within that request, and leaves in the
response body. Nothing about it is written down.

## What the app does

- **Accepts** a resume two ways, both at request time: pasted text, or an
  uploaded `.txt`/`.pdf` file.
- **Extracts** plain text from it. PDF format is detected by the file's own
  leading bytes (`%PDF-`), never by the filename extension or the
  client-supplied `Content-Type` — both are attacker-controlled. A PDF with no
  text layer (a scan) is rejected with `422`; OCR is out of scope for v1.
- **Returns** the extracted text in the response body, with
  `Cache-Control: no-store` so that no CDN or browser cache retains it.
- **Holds nothing.** See "The server is stateless" below.

## What the app does not do

- **Not committed.** No resume file, extracted text, or candidate data goes into
  source control. `.gitignore` carries targeted patterns (`resume*.txt`,
  `resume*.pdf`, `/uploads/`, `/tmp-resume/`) so a stray real resume cannot be
  committed by accident.
- **Not logged.** The intake path is forbidden from calling `console` by an
  ESLint `no-console: 'error'` override covering `lib/resume/**`,
  `app/api/resume/**`, and `app/resume/**`, with exactly one sanctioned
  exception: `lib/resume/safe-log.ts`. That logger accepts a fixed struct of
  scalars (`event`, `bytes`, `characters`, `pages`, `errorCode`) and nothing
  else, so no call site can widen a log line into something carrying content.
  **Filenames are treated as content and are never logged** — they routinely
  contain a person's full name.
- **Not in a URL.** No query parameter, no path segment, no `redirect()` carries
  resume text. Next.js dev and production request logs record method + path +
  status, so anything in a URL is logged by the platform whether or not our code
  logs it.
- **Not written to disk.** The handler reads, extracts, and responds. It creates
  no temp file, touches no database, and holds no module-level cache.
- **Not in browser storage.** The `/resume` page keeps the result in React state
  for the session — no `localStorage`, `sessionStorage`, or IndexedDB.
- **Not echoed from a parser.** Exception messages are never returned to the
  client or written to a log. PDF.js can quote bytes from the stream it failed
  to parse, which is resume content; failures are mapped to fixed codes first.

## The server is stateless, on purpose

`POST /api/resume` retains nothing. There is no module-global `Map`, no temp
file, no database row. The client holds the extracted text in React state, and
downstream milestones re-send it on each request.

This is the only version of "never persisted" that has no eviction bug. On
Vercel, in-memory state is neither durable nor reliably shared across
invocations, so a "keep it in a global for later" cache would be a leak waiting
to happen — and one whose cleanup path could only be tested by hoping. Holding
nothing means there is nothing to evict and nothing to leak.

## How this is enforced

Enforcement is mechanical, not aspirational:

- **`npm run lint`** fails on any `console.` call under `lib/resume/**`,
  `app/api/resume/**`, or `app/resume/**`, except `lib/resume/safe-log.ts`. The
  client path is covered because the form there holds the extracted text in React
  state: a stray `console.log(result.text)` would leak the same resume text to
  the browser console — a different sink, the same disclosure.
- **`__tests__/resume-privacy.test.ts`** is the canary test. It plants a marker
  string in a resume, sends it through every intake path, and then asserts the
  marker appears in no `console` output, in no file anywhere in the worktree
  (including untracked ones), in no file created during the request, and in no
  git-tracked file or commit. It also asserts the intake path creates and
  deletes nothing at all.
- **`__tests__/resume-intake.test.ts`** asserts no response header or body
  echoes raw PDF bytes, and that `Cache-Control: no-store` is present on every
  outcome.

The canary test is expected to fail when deliberately broken — adding
`console.info(text)` to the extraction path, or writing the marker into any
fixture, must turn it red. If a change makes it pass for the wrong reason, that
is the bug.

## Related

- [PRD](PRD.md) — **§v1 scope** item 6 ("resume content is runtime input only…
  never committed to source control, never logged in plaintext by the app"),
  **§Data sources** ("Never committed to the repo; not logged in plaintext"),
  and **§Risks → Resume leakage** ("any bug that logs, caches, or commits raw
  resume text is a privacy problem for the candidate").
- README section "Important: resume handling".
