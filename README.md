# interview-prep

Resume-driven, role/company-tailored interview prep tool.

Given a resume plus a target role and company, this tool researches the
company/role and generates likely interview questions and talking
points grounded in the candidate's actual background — not generic
interview advice.

## Status

End-to-end for the v1 flow. Submitting the form on `/` (resume + role +
company) researches the company, generates interview questions, and builds
talking points for each one, stores the result, and redirects to
`/doc/<token>` where the whole prep doc is rendered as a shareable page.

Everything is grounded and extractive: there is no LLM call anywhere in the
pipeline, so no company fact, question, or talking point is invented. Company
research quotes verbatim excerpts from real search results and cites each one;
questions and talking points quote verbatim excerpts from the resume or from a
cited research source. When research finds nothing — or finds only a
disambiguation page — the doc says so explicitly instead of guessing.

See [docs/PRD.md](docs/PRD.md) for scope, stack, and milestones. Milestones are
tracked as issues in the WAY Linear project.

## Important: resume handling

Resume content is runtime input only: never committed to this repo, never
logged in plaintext by the app. Do not add real resume files, extracted
resume text, or personal candidate data to source control. Treat any resume
as request-time data only.

The intake path is `POST /api/resume` (accepts a paste or a `.txt`/`.pdf`
upload) with the UI at `/resume`, reachable from the home page. It is
stateless: nothing is written to disk, no database row is created, and the
extracted text is returned in the response body and held in React state for
the session.

See [docs/resume-handling.md](docs/resume-handling.md) for the full
contract: what the intake path accepts, everything it must not do
(log, write to disk, commit, put content in a URL, put it in browser
storage), and how each of those is mechanically enforced.

This contract comes from [docs/PRD.md](docs/PRD.md): **§v1 scope** item 6
("resume content is runtime input only… never committed to source control,
never logged in plaintext by the app"), **§Data sources** ("Never committed to
the repo; not logged in plaintext"), and **§Risks → Resume leakage** ("any bug
that logs, caches, or commits raw resume text is a privacy problem for the
candidate").

## Stack

- Next.js 16 (App Router), deployed on Vercel
- Neon (Postgres) for persistence (wired up; see Database below)
- Company/role research via a web search provider: Tavily when
  `TAVILY_API_KEY` is set, otherwise the keyless Wikipedia provider
- No LLM: questions and talking points are built from fixed templates plus
  text quoted verbatim from the resume and the cited sources
- Vitest for tests, ESLint (flat config) for linting

## Development commands

Node 24 (see `.nvmrc`). Install with `npm ci`, then:

```bash
npm run dev        # start the dev server on http://localhost:3000
npm run lint       # eslint .
npm run typecheck  # tsc --noEmit
npm test           # vitest run
npm run build      # next build
```

CI (`.github/workflows/ci.yml`) runs `npm ci` then lint, typecheck, test,
and build on every push and pull request.

## Database

Persistence uses Postgres (Neon/Vercel). Set one of these env vars (see
`env.example`; copy to `.env.local`):

- `DATABASE_URL` — e.g. `postgres://user:password@localhost:5432/interview_prep`
- `POSTGRES_URL` — also accepted (Vercel/Neon); `DATABASE_URL` wins if both are set

Apply the schema with:

```bash
npm run db:migrate
```

This runs every `db/migrations/*.sql` file in filename order, each in a
transaction. The SQL is idempotent (`CREATE TABLE IF NOT EXISTS`), so it is
safe to re-run. The script never prints the connection string.

Note: the migration uses `gen_random_uuid()`, which is built in on
Postgres 13+. On older versions, run `CREATE EXTENSION IF NOT EXISTS pgcrypto;`
first.

### Share links

Each generated prep doc gets an unguessable UUIDv4 share token and is
viewable at `/doc/<token>`. There are no accounts: anyone with the link can
view the doc, and tokens that are not valid UUIDv4 are rejected without
querying the database.

## Running end to end locally

The flow runs against a throwaway local Postgres. No database account, cloud
service or API key is required — but **company research does need internet
access**, because the default search provider is Wikipedia (see below).

1. Start a local Postgres:

   ```bash
   docker run --rm -e POSTGRES_PASSWORD=postgres -p 5432:5432 postgres:16
   ```

2. Put this in `.env.local` (it is gitignored; never commit a real connection
   string — `env.example` at the repo root is the placeholder-only template to
   copy from):

   ```
   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres
   ```

3. Apply the schema and start the app:

   ```bash
   npm run db:migrate
   npm run dev
   ```

4. Open <http://localhost:3000> and submit the form with a resume, a role and a
   company. You should be redirected to `/doc/<uuid>` with the generated doc.

### The two entry points

Both paths end at the same place — a shareable `/doc/<uuid>`:

- **`/` (paste and generate).** Resume text, role and company in one form.
  One submit, and you land on the doc.
- **`/resume` (upload, then generate).** Paste text *or* upload a `.txt`/`.pdf`,
  click **Extract resume**, and a second form appears below the extracted text
  asking for the role and company. Submitting that generates the doc. This is
  what makes an uploaded PDF a usable starting point: the extracted text is
  carried straight into the generate form, so a PDF can become a prep doc
  without being retyped.

The extracted text stays in React state and in the POST body of that second
form. It is never put in a URL, query, hash, router state, cookie, or browser
storage — see [docs/resume-handling.md](docs/resume-handling.md).

### Verifying the flow

```bash
npm test
```

runs the suite, including `__tests__/e2e.output-page.test.tsx` — a hermetic
end-to-end test that drives the real server action and the real `/doc/<token>`
route with the database, the search provider and `next/navigation` mocked, so it
needs no Postgres and no network. It asserts the redirect target is a UUIDv4, the
rendered page carries the heading, questions, talking points, the sourced
`Sources` list, and the **View as Markdown** link pointing at
`/doc/<token>/markdown`, that an unknown token renders not-found, and that a run
with no search provider still produces a page that says it has no sources rather
than inventing facts. `__tests__/resume-form.handoff.test.tsx` covers the
`/resume` handoff form.

For the mobile-width check (acceptance criterion: readable and usable at a phone
viewport), `scripts/mobile-check.mjs` measures a real rendered page headlessly at
375x812 and 320x640 — asserting no horizontal overflow, a `Sources` heading, and
the markdown link, and writing screenshots to a temp dir outside the repo:

```bash
node scripts/mobile-check.mjs http://localhost:3100 /doc/<token>
```

Playwright is **not** a project dependency and is not in `package.json`; the
script resolves an existing install (including the `npx` cache) and exits with a
clear message if it cannot find one. It is headless-only — this is meant to run on
machines with no display. See [docs/e2e-mobile-check.md](docs/e2e-mobile-check.md)
for the exact commands and the observed result.

Company research uses the keyless Wikipedia provider by default, which **requires
internet access** — `getSearchProvider()` always returns a provider
(`lib/research/search-provider.ts`); it falls back to Wikipedia when
`TAVILY_API_KEY` is unset. To use Tavily instead, set `TAVILY_API_KEY` in
`.env.local` — it is read at request time and never logged.

With no network, the Wikipedia request fails, and the run is stored as
`status: 'no_info'` with reason `search_failed`. The page still renders — with
questions and talking points grounded in your resume — and its Sources section
shows a "No sources" note, and the research notes state that the search request
itself failed rather than claiming the company has no public information. Nothing
is invented to fill the gap.

### Markdown export

Every prep doc is also available as Markdown at `/doc/<token>/markdown`, served
as `text/markdown; charset=utf-8`. The HTML page links to it as **View as
Markdown** in the header. An unknown or malformed token returns 404, the same as
the HTML route.

## Contributing

This repo is built incrementally by an autonomous agent pool against
Linear issues in the WAY project. See `docs/PRD.md` before picking up
work — it has the real v1 scope and the open questions still waiting
on a decision.
