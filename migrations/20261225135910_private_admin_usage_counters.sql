-- Server connector only. No client policies or grants.
CREATE TABLE public.admin_usage (
  bucket bigint NOT NULL,
  metric text NOT NULL,
  total bigint NOT NULL,
  PRIMARY KEY (bucket, metric)
);
CREATE TABLE public.admin_activity (
  owner text PRIMARY KEY REFERENCES public.users(name) ON DELETE CASCADE,
  last_day bigint NOT NULL
);
CREATE TABLE public.admin_sync (
  id integer PRIMARY KEY CHECK (id=1),
  checked bigint NOT NULL,
  failed integer NOT NULL
);
REVOKE ALL ON public.admin_usage, public.admin_activity, public.admin_sync FROM PUBLIC, anon, authenticated;
ALTER TABLE public.admin_usage ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_sync ENABLE ROW LEVEL SECURITY;
