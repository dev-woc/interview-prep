# interview-prep

Resume-driven, role/company-tailored interview prep tool.

Given a resume plus a target role and company, this tool researches the
company/role and generates likely interview questions and talking
points grounded in the candidate's actual background — not generic
interview advice.

## Status

Scaffold stage. See [docs/PRD.md](docs/PRD.md) for scope, stack, and
milestones. Milestones are tracked as issues in the WAY Linear project.

## Important: resume handling

Resume content is a runtime input, never committed to this repo. Do
not add real resume files, extracted resume text, or personal
candidate data to source control. Treat any resume as request-time
data only.

See [docs/resume-handling.md](docs/resume-handling.md) for the full
contract: what the intake path accepts, everything it must not do
(log, write to disk, commit, put content in a URL, put it in browser
storage), and how each of those is mechanically enforced.

## Stack

- Next.js (App Router), deployed on Vercel
- Neon (Postgres) for persistence (wired up; see Database below)
- LLM access via the shared CliProxyAPI pool (not wired up yet)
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
`.env.example`; copy to `.env.local`):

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

## Contributing

This repo is built incrementally by an autonomous agent pool against
Linear issues in the WAY project. See `docs/PRD.md` before picking up
work — it has the real v1 scope and the open questions still waiting
on a decision.
