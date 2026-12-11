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

## Stack

- Next.js (App Router), deployed on Vercel
- Neon (Postgres) for any persistence (not wired up yet)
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

## Contributing

This repo is built incrementally by an autonomous agent pool against
Linear issues in the WAY project. See `docs/PRD.md` before picking up
work — it has the real v1 scope and the open questions still waiting
on a decision.
