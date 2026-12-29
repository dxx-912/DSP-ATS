-- Server code uses the service role (secret key). It bypasses RLS but still needs table
-- privileges. Hosted projects no longer grant these by default, so grant them here.
-- This does not change what anon or authenticated can do.

grant usage on schema public to service_role;

grant select, insert, update, delete on table
  public.profiles,
  public.members,
  public.cycles,
  public.events,
  public.status_templates,
  public.rushees,
  public.rushee_pipeline,
  public.rushee_releases,
  public.check_ins,
  public.votes,
  public.test_personas
to service_role;

-- audit_log is insert only, for the service role too.
grant select, insert on table public.audit_log to service_role;

-- Tables added by later migrations.
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
