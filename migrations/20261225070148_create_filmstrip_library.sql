-- Server-only tables. Filmstrip authenticates requests with its existing session cookie.
CREATE TABLE public.users (
  name text PRIMARY KEY,
  salt text NOT NULL,
  digest bytea NOT NULL
);
CREATE TABLE public.diary_profiles (
  owner text PRIMARY KEY REFERENCES public.users(name) ON DELETE CASCADE,
  handle text NOT NULL
);
CREATE TABLE public.sessions (
  token text PRIMARY KEY,
  name text NOT NULL REFERENCES public.users(name) ON DELETE CASCADE,
  expires bigint NOT NULL
);
CREATE INDEX sessions_expiry ON public.sessions(expires);
CREATE TABLE public.attempts (
  name text PRIMARY KEY,
  count integer NOT NULL,
  expires bigint NOT NULL
);
CREATE TABLE public.projects (
  owner text NOT NULL REFERENCES public.users(name) ON DELETE CASCADE,
  id text NOT NULL,
  name text NOT NULL,
  body text NOT NULL,
  modified bigint NOT NULL,
  PRIMARY KEY(owner,id)
);
-- The Data API must not expose password hashes, sessions or project bodies.
REVOKE ALL ON public.users,public.diary_profiles,public.sessions,public.attempts,public.projects FROM PUBLIC,anon,authenticated;
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diary_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
