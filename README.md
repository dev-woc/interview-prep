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

## Stack (planned)

- Next.js (App Router) on Vercel
- Neon (Postgres) for any persistence
- LLM access via the shared CliProxyAPI pool

## Contributing

This repo is built incrementally by an autonomous agent pool against
Linear issues in the WAY project. See `docs/PRD.md` before picking up
work — it has the real v1 scope and the open questions still waiting
on a decision.
