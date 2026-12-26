-- Amplify runs each file in a transaction, so CONCURRENTLY is unavailable.
-- Fail and retry at a quieter time rather than queue project saves indefinitely.
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '5s';

CREATE INDEX projects_recent ON public.projects (
  owner,
  (CASE WHEN substr(id,1,6)='draft:' THEN 1 ELSE 0 END),
  modified DESC,
  id
);
