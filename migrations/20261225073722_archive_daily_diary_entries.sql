-- Only the server can read an account's saved Letterboxd history.
CREATE TABLE public.diary_entries (
  owner text NOT NULL REFERENCES public.users(name) ON DELETE CASCADE,
  handle text NOT NULL,
  entry_key text NOT NULL,
  watched text NOT NULL,
  film text NOT NULL,
  PRIMARY KEY(owner,handle,entry_key)
);
CREATE INDEX diary_month ON public.diary_entries(owner,handle,watched);
CREATE TABLE public.diary_sync (
  owner text PRIMARY KEY REFERENCES public.users(name) ON DELETE CASCADE,
  handle text NOT NULL,
  completed bigint NOT NULL
);
REVOKE ALL ON public.diary_entries,public.diary_sync FROM PUBLIC,anon,authenticated;
ALTER TABLE public.diary_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.diary_sync ENABLE ROW LEVEL SECURITY;
