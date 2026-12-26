-- Amplify applies this file in one transaction. Bound both the wait behind
-- existing writers and the build that blocks new writes. Retry at low traffic
-- if either timeout rolls the migration back.
SET LOCAL lock_timeout = '500ms';
SET LOCAL statement_timeout = '5s';
CREATE INDEX diary_handle ON public.diary_profiles(lower(handle),owner);
