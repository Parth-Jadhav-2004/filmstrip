-- Retain legacy credentials for a staged import. Clerk accounts have none here.
ALTER TABLE public.users ALTER COLUMN salt DROP NOT NULL;
ALTER TABLE public.users ALTER COLUMN digest DROP NOT NULL;
CREATE TABLE public.clerk_identities (
  user_id text PRIMARY KEY,
  owner text NOT NULL UNIQUE REFERENCES public.users(name) ON DELETE CASCADE
);
REVOKE ALL ON public.clerk_identities FROM PUBLIC,anon,authenticated;
ALTER TABLE public.clerk_identities ENABLE ROW LEVEL SECURITY;
