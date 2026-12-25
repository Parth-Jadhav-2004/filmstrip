CREATE TABLE public.studio_accounts (
 owner text PRIMARY KEY REFERENCES public.users(name) ON DELETE CASCADE,
 email text UNIQUE,
 verified integer NOT NULL DEFAULT 0,
 step integer NOT NULL DEFAULT 0,
 settings text NOT NULL DEFAULT '{}',
 verification text,
 recovery text,
 recovery_until bigint,
 sent bigint NOT NULL DEFAULT 0
);
INSERT INTO public.studio_accounts(owner,verified) SELECT name,1 FROM public.users;
REVOKE ALL ON public.studio_accounts FROM PUBLIC,anon,authenticated;
ALTER TABLE public.studio_accounts ENABLE ROW LEVEL SECURITY;
