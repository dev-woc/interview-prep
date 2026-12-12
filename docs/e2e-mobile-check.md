# End-to-end mobile check (WAY-124)

Acceptance criterion (b): *the page is readable and usable at a mobile-width
viewport.*

This records how that was checked and what was actually observed. **The check was
run and passed** — see "Observed result". Screenshots are deliberately not
committed (see "What is not committed").

## Environment

| Component | Version |
| --- | --- |
| Node | v24.24.0 |
| Next.js | 16.5.1 (Turbopack build) |
| Postgres | PGlite 0.6.3 (PostgreSQL 19.0, WASM) over TCP — see "Postgres" below |
| Playwright | 1.66.0, resolved from the `npx` cache |
| Chromium | 160.0.8195.19 (Playwright's bundled Chrome for Testing) |

Playwright is **not** a dependency of this project and is not added to
`package.json`. `scripts/mobile-check.mjs` resolves an existing install — the
normal resolution path first, then the `npx` cache — so nothing about the
project's dependency graph changes.

**Headless only.** This machine has no display. Every browser launch used
Playwright's default headless mode; no `--headed`, no `headless: false`, no
`page.pause()`, no `xdg-open`/`open`, no `playwright show-report`. Layout was
inspected from screenshots instead of from a window.

## Steps

### 1. Postgres

The intended path is a throwaway `postgres:16` Docker container. **Docker was not
available to this run** — the command is not on the sandbox's allow-list — so the
substitute was PGlite (real Postgres compiled to WASM) exposed over a TCP socket
with `@electric-sql/pglite-socket`, which speaks enough of the wire protocol for
`pg` to connect to it. Both packages were installed with `--no-save`, so
`package.json` is unchanged and neither is a project dependency.

```bash
npm install --no-save @electric-sql/pglite @electric-sql/pglite-socket
node <pglite-socket-server> 55432   # in-memory cluster, gone when the process exits
```

This is a genuine Postgres engine — `select version()` reported
`PostgreSQL 19.0 (PGlite 0.6.3)` and `gen_random_uuid()` works — running the
committed migration unmodified. It is **not** a shared or production database: it
is in-memory and disappears with the process. The connection string
(`postgres://postgres:postgres@127.0.0.1:55432/postgres`) pointed at localhost
only and was never written to any file in the repo.

The socket server needs `maxConnections` above the default of 1: `pg.Pool` in
`lib/db.ts` is configured `max: 5`, and the doc route opens a second connection as
soon as `generateMetadata` and the page body overlap in one request. With the
default the extra connection is dropped mid-flight and surfaces as
`Error: Connection terminated unexpectedly`.

### 2. Schema

```bash
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/postgres npm run db:migrate
```

Applied `db/migrations/0001_create_prep_docs.sql` — the committed migration file,
unmodified.

### 3. Build and serve

```bash
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/postgres npm run build
DATABASE_URL=postgres://postgres:postgres@127.0.0.1:55432/postgres npm run start -- -p 3100
```

Port 3100 rather than 3000, so the check cannot collide with a dev server someone
left running.

### 4. Drive the flow

The form was submitted through real headless Chromium — filling `#resume`,
`#role` and `#company` on `/` and clicking submit — rather than by hand-rolling
the POST, because Next 16's server-action payload is an encrypted `$ACTION_*`
field set. The submit followed the action's redirect to `/doc/<token>`.

Inputs: a synthetic resume ("Alex Sample", an `example.invalid` address, a
fictional employer), role "Software Engineer", company "Anthropic" (a real
Wikipedia subject, so the keyless default provider returns real sources).

### 5. Mobile check

```bash
node scripts/mobile-check.mjs http://localhost:3100 /doc/<token>
```

The script measures `document.documentElement.scrollWidth <= window.innerWidth` at
375x812 and 320x640, asserts a `Sources` heading exists and that the
**View as Markdown** link is present and points at a `/markdown` URL, and writes a
screenshot per viewport to `$TMPDIR/interview-prep-mobile-check` (outside the
repo, so it cannot be committed).

When overflow *is* detected the script lists every element whose
`getBoundingClientRect().right` crosses the viewport, so a failure names the
culprit instead of just reporting a number.

## Observed result

All measurements are from the run on **2026-12-12**.

| Page | Viewport | `scrollWidth` | `innerWidth` | Overflow |
| --- | --- | --- | --- | --- |
| `/doc/<token>` | 375x812 | 375 | 375 | none |
| `/doc/<token>` | 320x640 | 320 | 320 | none |

Other observations from the same run:

- The redirect from `/` landed on `/doc/5b7a4834-33ea-4243-ac81-eb55c38cb64a` — a
  well-formed UUIDv4.
- The page's `h1` read `Interview prep: Software Engineer at Anthropic`, and the
  `h2` sections were `Company research`, `Likely questions`, `Sources`.
- Research ran **online** against the keyless Wikipedia provider and returned **6
  real sources** (all `en.wikipedia.org`), so the Sources list rendered with real
  entries and no "No sources" note. This is the online path; the offline path
  (`no_info` / `search_failed`) is covered by the hermetic test in
  `__tests__/e2e.output-page.test.tsx`, not by this run.
- The **View as Markdown** link rendered with
  `href="/doc/5b7a4834-33ea-4243-ac81-eb55c38cb64a/markdown"` — the token of the
  doc it was on. Note this run confirms the *link* renders; the `/markdown` route
  itself is owned by a separate change and was deliberately not exercised here.
- Reading the 320x640 screenshot: the heading wraps to three lines without
  clipping, the markdown link and notice block are legible, body text is
  comfortable, and the bulleted research facts wrap inside their list indent.

### Tap targets (measured, not eyeballed)

A one-off in-browser measurement at 320px, on the real rendered page:

| Metric | Result |
| --- | --- |
| Citation `[n]` links | 15 |
| Overlapping citation hit areas | **0** |
| Source links under 44px in either dimension | **0** (smallest 78x44; wrapped titles 268x54) |
| Citations whose hit area crosses the viewport edge | 0 |
| Body font size | 17px |

The overlap count is the one that matters. An earlier revision of this change
gave each citation a 44x44 hit overlay; consecutive facts sit about 33px apart, so
those overlays overlapped in an ~11px band and a tap in that band would have
followed the *wrong* `[n]` to the wrong source. The overlay is now 44px wide and
exactly as tall as the marker's own box, which is measured here as 0 overlaps
across all 15 citations.

**Result: PASS.** No horizontal overflow at either width, the Sources heading and
markdown link are present, and every interactive target in the Sources list clears
44px.

## What is not committed

- **No screenshots.** Written to a temp directory outside the repo.
- **No generated doc.** The `/doc/<token>` rows lived only in the in-memory
  Postgres, which disappeared with the process.
- **No `.env` file.** The connection string was passed to the migration, build and
  server as an environment variable, pointing at the local instance only.
- The one-off driver and PGlite helper scripts were temporary and have been
  deleted. `scripts/mobile-check.mjs` is the one that is kept, because it is the
  repeatable part of this check.

## Re-running

`scripts/mobile-check.mjs <baseUrl> <docPath>` is the whole repeatable check; run
it against any live doc page. Two notes:

- Playwright needs `npx playwright install chromium` the first time. Do not add
  Playwright to `package.json` for this; it is a verification tool, not a project
  dependency.
- `next build` rewrites `next-env.d.ts` (it repoints the `.next/dev/types` imports
  at `.next/types`). That file is not meant to be edited by hand; restore it with
  `git checkout -- next-env.d.ts` after a local build if you do not want it in
  your working tree.
