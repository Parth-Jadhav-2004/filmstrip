CREATE INDEX projects_recent ON public.projects (
  owner,
  (CASE WHEN substr(id,1,6)='draft:' THEN 1 ELSE 0 END),
  modified DESC,
  id
);
