# End-to-end mobile check (WAY-124)

Acceptance criterion (b): *the page is readable and usable at a mobile-width
viewport.*

This records how that was checked, and what was actually observed. **The check
was run and passed** — see "Observed result" below. The screenshots it produced
are deliberately not committed (see "What is not committed").

## Environment

| Component | Version |
| --- | --- |
| Node | v24.24.0 |
| Next.js | 16.5.1 (Turbopack build) |
| Postgres | `postgres:16` in Docker (throwaway container) |
| Docker | 29.1.3 |
| Playwright | 1.66.0, via `npx` |
| Chromium | `chromium-1259` (Playwright's bundled Chrome for Testing) |

Playwright is **not** a dependency of this project and is not added to
`package.json`. The check drives the `npx`-resolved copy, so nothing about the
project's dependency graph changes.

**Headless only.** This machine has no display. Every browser launch used
Playwright's default headless mode; no `--headed`, no `headless: false`, no
`page.pause()`, no `xdg-open`/`open`, no `playwright show-report`. Layout was
inspected from screenshots instead of from a window.

## Steps

### 1. Throwaway Postgres

Never a shared or production database — a container that is removed on exit:

```bash
docker run --rm --name way124-pg \
  -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
```

### 2. Schema

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run db:migrate
```

Applied `db/migrations/0001_create_prep_docs.sql` — the committed migration file,
unmodified.

### 3. Build and serve

```bash
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run build
DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres PORT=3100 npm start
```

Port 3100 rather than 3000, so the check cannot collide with a dev server
someone left running.

### 4. Drive the flow headlessly at 375x812

A script launched Chromium at a 375x812 viewport (iPhone-class, the narrow end of
the "mobile-width" range) and did:

1. `GET /`, fill in resume + role + company, submit, follow the redirect to
   `/doc/<token>`.
2. On `/doc/<token>`: screenshot, and evaluate
   `document.documentElement.scrollWidth <= window.innerWidth`.
3. `GET /resume`, paste resume text, click **Extract resume**, confirm the
   handoff form appears, then fill in role + company and submit that form —
   exercising the upload → generate path that WAY-124 added.
4. On the resulting `/doc/<token>`: measure overflow again.

Horizontal overflow was measured as
`document.documentElement.scrollWidth <= window.innerWidth`, and when it failed
the script also listed every element whose `getBoundingClientRect().right`
exceeded the viewport, so a failure would name the culprit rather than just
report a number.

### 5. Inspect the screenshots

Full-page shots of the doc page are ~25,000 px tall at this width, which is not
something a person can read. So the layout was also captured as three
viewport-sized (375x812) screenshots — top of the page, the **Likely questions**
section, and the **Sources** section — and looked at directly.

## Observed result

All measurements below are from the run on 2026-12-12. Inputs: a synthetic
resume, role "Software Engineer", company "Anthropic" (a real Wikipedia subject,
so the keyless default provider returns real sources).

| Page | `scrollWidth` | `innerWidth` | Overflow |
| --- | --- | --- | --- |
| `/` | 375 | 375 | none |
| `/doc/<token>` (from `/`) | 375 | 375 | none |
| `/resume`, before extraction | 375 | 375 | none |
| `/resume`, after extraction (handoff form visible) | 375 | 375 | none |
| `/doc/<token>` (from `/resume`) | 375 | 375 | none |

Other observations from the same run:

- The redirect from `/` landed on `/doc/6aa5745b-252f-445c-a401-605f3b94d72f` —
  a well-formed UUIDv4, as expected.
- The page's `h1` read `Interview prep: Software Engineer at Anthropic`.
- The `h2` sections were `Company research`, `Likely questions`, `Sources`.
- The Sources list rendered **6** entries, each an `<li id="source-N">` linking to
  a real `en.wikipedia.org` page — acceptance criterion (c), confirmed on a real
  render rather than only in the mocked test.
- The `/resume` path worked end to end: extraction succeeded, the handoff form
  appeared, its hidden input carried the extracted text verbatim (269 characters,
  exact match against what was pasted), and submitting it redirected to
  `/doc/40b9497b-9aac-4c6b-ac68-9451a2e993e9`.
- Reading the viewport screenshots: the heading wraps to two lines without
  clipping, body text is comfortably readable at 375px, the citation markers sit
  as superscripts without colliding with the text, quoted excerpts wrap inside
  their blockquotes, and the numbered source list wraps long titles
  ("Anthropic–United States Department of Defense dispute") across lines rather
  than overflowing.

**Result: PASS.** No horizontal overflow at 375px on any page, on either entry
path, and the doc page is readable at that width.

## What is not committed

- **No screenshots.** They were written to a temp directory outside the repo and
  deleted after the check.
- **No generated doc.** The `/doc/<token>` rows live only in the throwaway
  container, which was removed with `docker run --rm`; nothing was exported or
  committed.
- **No `.env` file.** The connection string was passed to the migration, build and
  server as an environment variable, pointing at the local container only.
- The driver script was temporary and has been deleted.

## Re-running

The steps above are the exact sequence. Two notes for whoever re-runs it:

- `next build` rewrites `next-env.d.ts` (it repoints the `.next/dev/types` imports
  at `.next/types`). That file is not meant to be edited by hand, and this change
  does not include it — restore it with `git checkout -- next-env.d.ts` after a
  local build if you do not want it in your working tree.
- Playwright needs `npx playwright install chromium` the first time. Do not add
  Playwright to `package.json` for this; it is a one-off check, not a project
  dependency.
