-- Only the server database connector can access these tables. No Data API policies.
CREATE TABLE public.catalog_cache (
  cache_key text PRIMARY KEY,
  payload text,
  expires bigint NOT NULL DEFAULT 0,
  lease_until bigint NOT NULL DEFAULT 0,
  owner text
);
CREATE INDEX catalog_expiry ON public.catalog_cache(expires);
CREATE TABLE public.catalog_pacing (
  provider text PRIMARY KEY,
  next_slot bigint NOT NULL,
  blocked_until bigint NOT NULL DEFAULT 0
);
REVOKE ALL ON public.catalog_cache, public.catalog_pacing FROM PUBLIC, anon, authenticated;
ALTER TABLE public.catalog_cache ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalog_pacing ENABLE ROW LEVEL SECURITY;
