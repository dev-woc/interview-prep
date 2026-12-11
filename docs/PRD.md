# PRD: interview-prep

Status: v1 scaffold draft. Written 2026-12-11. Owner: Jordan. Agent: interview-prep.

## Problem

Generic interview advice ("tell me about yourself", STAR method 101) doesn't
help once you're actually sitting down for a specific interview at a
specific company for a specific role. The useful prep is: given MY actual
background, what is THIS company likely to ask, and how do I answer with
MY real experience instead of a textbook answer?

Today that prep is manual: re-read your resume, guess at the role's
likely focus areas, skim the company site, and improvise talking points
under time pressure. There's no tool that connects "this resume" +
"this role/company" into a tailored set of likely questions and talking
points.

Trigger case: Jordan has a systems engineer interview at STR on
2026-12-11, 2pm. That interview is the first real test case, not the
whole project — this tool is meant to outlive that one interview and
work for any future resume/role/company combination.

## Users

- Primary: Jordan, preparing for his own interviews, ad hoc and
  time-pressured (same-day or next-day use is common).
- Secondary (v1+): anyone on the dev-woc side who wants resume-driven
  prep for their own interviews. No multi-tenant auth model needed for
  v1 — see out of scope.

## v1 scope

1. Input intake: resume (text paste or file upload, see data sources)
   + target role title + target company name.
2. Company/role research step: pull public information about the
   company (what they do, recent news, likely tech stack / role focus)
   to ground the generated questions in something real, not generic
   filler.
3. Question generation: produce a list of likely interview questions
   tailored to the resume + role + company, grouped by category
   (behavioral, technical/role-specific, company-fit).
4. Talking points: for each question, 2-4 bullet talking points that
   reference the candidate's ACTUAL resume content (specific projects,
   tools, numbers) rather than generic advice. STAR-method shape
   (situation/task/action/result) for behavioral questions.
5. Output: a single readable document (markdown, rendered in a simple
   web page) the candidate can skim in the waiting room. No login
   required for v1 (single-user / link-based access is fine).
6. Resume handling: resume content is runtime input only. It is
   accepted at request time, used to generate output, and persisted
   (if at all) outside the git repo — never committed to source
   control, never logged in plaintext by the app. TBD (Jordan): where
   generated prep docs get stored long-term — default is Neon DB
   keyed by a random share link, no account needed.

## Out of scope (v1)

- Multi-user accounts / auth / login system.
- Mock interview simulation (voice, live Q&A back-and-forth).
- Automated company research beyond a single web-search-grounded pass
  (no scraping job boards, no LinkedIn integration).
- Resume parsing beyond plain text/PDF text extraction (no OCR of
  scanned/image resumes in v1).
- Mobile app. Web only.
- Tracking interview outcomes / feedback loop into future prep quality.
  Worth revisiting post-v1 once there's usage data.
- Payment/billing (single operator, no paid tiers in v1).

## Stack

House default, no reason to deviate:

- Frontend + API: Next.js (App Router), deployed on Vercel.
- Database: Neon (Postgres), only if we persist anything beyond a
  single request/response — TBD (Jordan): confirm whether generated
  prep docs should persist at all, or if session-only output
  (download/copy, nothing stored) is acceptable for v1. Default
  assumption for milestones below: persist with a random share-link
  id, no PII indexing.
- LLM access: through the existing CliProxyAPI pool (per
  agent-engineer conventions) rather than a hardcoded single provider
  key, so routing/cost control stays centralized. TBD (Jordan): confirm
  this app is allowed to call into the same pool as the agent fleet,
  or needs its own separate API key/budget.
- Testing: whatever `agent-engineer`'s run_tests.sh convention expects
  (Node/Vitest or Playwright for the web layer) — scaffold issue will
  pin this down concretely.

## Data sources

- Resume: user-provided at request time (paste or upload). Never
  committed to the repo; not logged in plaintext.
- Company/role info: public web search + the company's own site,
  fetched live per request (no persistent company database for v1).
  TBD (Jordan): is a paid search API acceptable (cost), or must this
  stay on free-tier/scraping-safe sources? Default assumption: free
  web search tool already available to the agent fleet, no new paid
  API account.
- No fabricated data: if a research step can't find real information
  about a company, the output says so explicitly rather than inventing
  plausible-sounding details.

## Risks

- Resume leakage: any bug that logs, caches, or commits raw resume
  text is a privacy problem for the candidate. Mitigation: scaffold
  issue includes an explicit "no resume content in logs or git" check.
- Fabrication: an LLM asked to research a company can confidently
  invent facts it didn't actually find. Mitigation: ground company
  research in retrieved search results; output a "sources" section;
  flag uncertain claims rather than stating them as fact.
- Scope creep from the same-day trigger: pressure to hack something
  together by 2pm today could produce throwaway code that doesn't
  serve the longer-term tool. Mitigation: this PRD and the milestones
  below are the actual v1 scope; today's interview is served (if at
  all) by Jordan's own manual prep, not by rushing unfinished code.
- Third-party dependency risk (web search / research API rate limits
  or cost). TBD (Jordan): see data sources section above.

## Milestones (v1)

1. Scaffold: repo structure, Next.js app skeleton, CI pipeline, test
   runner wired up and passing on an empty app. No features yet.
2. Resume intake: upload/paste endpoint + in-memory/session handling,
   with an explicit test proving resume text never touches git or
   persistent logs.
3. Company/role research: web-search-grounded research step that
   returns structured, sourced facts about a given company + role
   title (no fabrication, cites sources).
4. Question generation: given resume + research output, generate a
   categorized list of likely interview questions.
5. Talking points generation: for each generated question, produce
   resume-grounded talking points (STAR shape for behavioral).
6. Output page: render the full prep doc as a simple shareable
   markdown/web page; basic styling, works on mobile browser.
7. (Stretch, may slip past v1) Neon persistence: store generated prep
   docs behind a random share-link id so a candidate can reopen their
   prep doc later without regenerating it.

Each milestone is tracked as its own Linear issue (WAY team) with
acceptance criteria; see Linear project for current status.
