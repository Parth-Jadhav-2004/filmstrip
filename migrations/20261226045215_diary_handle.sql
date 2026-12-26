-- Page through normalized handles and find all owners sharing a feed.
CREATE INDEX diary_handle ON public.diary_profiles(lower(handle),owner);
