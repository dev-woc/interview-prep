-- Prep doc persistence: share-link storage (WAY-125)
-- Random, unguessable share_token (not sequential) is the only lookup key.
-- No accounts, no PII indexing — content is the generated prep doc JSON.

CREATE TABLE IF NOT EXISTS prep_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  share_token TEXT UNIQUE NOT NULL,
  content JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- share_token should be generated app-side as a long random string
-- (e.g. crypto.randomUUID() or a 128-bit+ random base62 string), never
-- a sequential/db-generated id, so a share link can't be enumerated.
