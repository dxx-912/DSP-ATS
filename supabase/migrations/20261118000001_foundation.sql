-- Phase 0: foundation
-- profiles, members, audit_log, UCLA domain allowlist, RLS helpers, admin functions.
--
-- Conventions used in every migration:
--   * RLS is enabled on every table in public.
--   * Table privileges are granted explicitly. Supabase's default grants to anon and
--     authenticated are revoked first, so a table is closed until we open it.
--   * Writes that need rules (role changes, approvals) go through security definer
--     functions, not direct table writes.
--   * Helper functions live in the private schema, which is not exposed through the API.

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Email domain allowlist (config lives in this table, managed by migrations)
-- ---------------------------------------------------------------------------

create table private.allowed_email_domains (
  domain text primary key check (domain = lower(domain))
);

insert into private.allowed_email_domains (domain) values ('ucla.edu'), ('g.ucla.edu');

-- Exact domain match, case insensitive. "x@cs.ucla.edu" and "x@ucla.edu.evil.com" fail.
create or replace function private.email_domain_allowed(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_email is not null
     and p_email ~ '^[^@\s]+@[^@\s]+$'
     and exists (
       select 1 from private.allowed_email_domains d
       where d.domain = lower(split_part(p_email, '@', 2))
     );
$$;

-- Callable by the app server before sending a code, so users get a clear message.
-- The trigger below is what actually enforces the rule.
create or replace function public.is_allowed_email(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.email_domain_allowed(p_email);
$$;

revoke all on function public.is_allowed_email(text) from public;
grant execute on function public.is_allowed_email(text) to anon, authenticated, service_role;

-- Blocks any auth user (OTP sign up, admin API, OAuth, email change) with a non UCLA email.
create or replace function private.enforce_email_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.email_domain_allowed(new.email) then
    raise exception 'Only UCLA email addresses can sign in'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger enforce_email_domain
  before insert or update of email on auth.users
  for each row execute function private.enforce_email_domain();

-- ---------------------------------------------------------------------------
-- audit_log (insert only)
-- ---------------------------------------------------------------------------

create table public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid,            -- null for system actions (bootstrap, cron)
  action text not null,
  target_table text,
  target_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index audit_log_created_at_idx on public.audit_log (created_at desc);
create index audit_log_target_idx on public.audit_log (target_table, target_id);

-- No updates or deletes. The retention purge (Phase 10) will set
-- app.allow_audit_purge = 'on' for its own transaction.
create or replace function private.block_audit_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_setting('app.allow_audit_purge', true) = 'on' then
    return old;
  end if;
  raise exception 'audit_log is insert only' using errcode = 'P0001';
end;
$$;

create trigger audit_log_insert_only
  before update or delete on public.audit_log
  for each row execute function private.block_audit_changes();

create or replace function private.audit(
  p_action text,
  p_target_table text default null,
  p_target_id uuid default null,
  p_details jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.audit_log (actor_user_id, action, target_table, target_id, details)
  values (auth.uid(), p_action, p_target_table, p_target_id, coalesce(p_details, '{}'::jsonb));
$$;

-- ---------------------------------------------------------------------------
-- profiles: one per auth user
-- ---------------------------------------------------------------------------

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text check (char_length(full_name) <= 120),
  preferred_name text check (char_length(preferred_name) <= 80),
  pronouns text check (char_length(pronouns) <= 40),
  phone text check (char_length(phone) <= 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

create or replace function private.handle_auth_user_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.profiles (user_id, email) values (new.id, lower(new.email));
  elsif new.email is distinct from old.email then
    update public.profiles set email = lower(new.email) where user_id = new.id;
  end if;
  return new;
end;
$$;

create trigger on_auth_user_change
  after insert or update of email on auth.users
  for each row execute function private.handle_auth_user_change();

-- ---------------------------------------------------------------------------
-- members: actives and admins
-- ---------------------------------------------------------------------------

create type public.member_role as enum ('active', 'admin');
create type public.member_status as enum ('pending', 'approved', 'revoked');

create table public.members (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles (user_id) on delete cascade,
  role public.member_role not null default 'active',
  status public.member_status not null default 'pending',
  is_new_initiate boolean not null default false,
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index members_status_idx on public.members (status, role);

create trigger members_updated_at
  before update on public.members
  for each row execute function private.set_updated_at();

-- There must always be at least one approved admin.
-- The advisory lock serializes concurrent demotions so two admins cannot
-- remove each other at the same time.
create or replace function private.guard_last_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_remaining int;
begin
  if old.role = 'admin' and old.status = 'approved'
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.status <> 'approved') then
    perform pg_advisory_xact_lock(hashtext('dsp_ats.last_admin_guard'));
    select count(*) into v_remaining
    from public.members
    where role = 'admin' and status = 'approved' and id <> old.id;
    if v_remaining = 0 then
      raise exception 'Cannot remove the last admin' using errcode = 'P0001';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger members_guard_last_admin
  before update or delete on public.members
  for each row execute function private.guard_last_admin();

-- ---------------------------------------------------------------------------
-- RLS helper functions. Use these in every policy, wrapped in (select ...)
-- so Postgres evaluates them once per statement.
-- ---------------------------------------------------------------------------

-- Approved member id for the current user (active or admin), else null.
create or replace function private.my_member_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.id from public.members m
  where m.user_id = auth.uid() and m.status = 'approved';
$$;

-- Approved active or approved admin.
create or replace function private.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.status = 'approved'
  );
$$;

create or replace function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = auth.uid() and m.status = 'approved' and m.role = 'admin'
  );
$$;

-- True if the given user is an approved member. Security definer so policies on
-- other tables can check membership without depending on members RLS.
create or replace function private.is_approved_member_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m
    where m.user_id = p_user_id and m.status = 'approved'
  );
$$;

-- ---------------------------------------------------------------------------
-- Privileges and RLS
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.members enable row level security;
alter table public.audit_log enable row level security;

revoke all on table public.profiles, public.members, public.audit_log from anon, authenticated;

-- profiles: read per policy; update only the editable columns. Email comes from auth.
grant select on table public.profiles to authenticated;
grant update (full_name, preferred_name, pronouns, phone) on table public.profiles to authenticated;

-- members and audit_log: read only. All writes go through the functions below.
grant select on table public.members to authenticated;
grant select on table public.audit_log to authenticated;

-- Own profile, any profile for admins, and approved members' profiles for approved members.
-- Phase 1 adds: actives read profiles of rushees in the active cycle.
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or (
      (select private.is_member())
      and private.is_approved_member_user(profiles.user_id)
    )
  );

create policy profiles_update on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()))
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

-- Members see their own row (so a pending user can see "pending"). Admins see all.
create policy members_select on public.members
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

create policy audit_log_select on public.audit_log
  for select to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Member functions
-- ---------------------------------------------------------------------------

-- "I'm an active": creates a pending membership for the caller.
create or replace function public.request_active_access(
  p_full_name text,
  p_preferred_name text default null
)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := nullif(btrim(p_full_name), '');
  v_row public.members;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if v_name is null then
    raise exception 'Full name is required' using errcode = '22023';
  end if;
  if exists (select 1 from public.members where user_id = v_uid) then
    raise exception 'You have already requested access' using errcode = 'P0001';
  end if;
  -- Phase 1: also reject if the caller is a rushee in the active cycle.

  update public.profiles
     set full_name = v_name,
         preferred_name = nullif(btrim(p_preferred_name), '')
   where user_id = v_uid;

  insert into public.members (user_id, role, status)
  values (v_uid, 'active', 'pending')
  returning * into v_row;

  perform private.audit('member.request_access', 'members', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.approve_member(p_member_id uuid)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.members;
begin
  perform private.require_admin();

  update public.members
     set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = p_member_id and status in ('pending', 'revoked')
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Member not found or already approved' using errcode = 'P0002';
  end if;

  perform private.audit('member.approve', 'members', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- Used both to deny a pending request and to revoke an approved member.
create or replace function public.revoke_member(p_member_id uuid)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.members;
  v_row public.members;
begin
  perform private.require_admin();

  select * into v_old from public.members where id = p_member_id for update;
  if v_old.id is null or v_old.status = 'revoked' then
    raise exception 'Member not found or already revoked' using errcode = 'P0002';
  end if;

  update public.members set status = 'revoked' where id = p_member_id
  returning * into v_row;

  perform private.audit('member.revoke', 'members', v_row.id,
    jsonb_build_object('previous_status', v_old.status, 'role', v_old.role));
  return v_row;
end;
$$;

create or replace function public.set_member_role(p_member_id uuid, p_role public.member_role)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.members;
  v_row public.members;
begin
  perform private.require_admin();

  select * into v_old from public.members where id = p_member_id for update;
  if v_old.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;
  if v_old.status <> 'approved' then
    raise exception 'Approve the member before changing their role' using errcode = 'P0001';
  end if;
  if v_old.role = p_role then
    return v_old;
  end if;

  update public.members set role = p_role where id = p_member_id
  returning * into v_row;

  perform private.audit('member.set_role', 'members', v_row.id,
    jsonb_build_object('from', v_old.role, 'to', p_role));
  return v_row;
end;
$$;

create or replace function public.set_new_initiate(p_member_id uuid, p_value boolean)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.members;
begin
  perform private.require_admin();

  update public.members set is_new_initiate = p_value where id = p_member_id
  returning * into v_row;

  if v_row.id is null then
    raise exception 'Member not found' using errcode = 'P0002';
  end if;

  perform private.audit('member.set_new_initiate', 'members', v_row.id,
    jsonb_build_object('value', p_value));
  return v_row;
end;
$$;

-- First admin. Service role only (server code or scripts). Only works while
-- there is no approved admin, so it cannot be used to add admins later.
create or replace function public.bootstrap_admin(p_email text)
returns public.members
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid;
  v_row public.members;
begin
  perform pg_advisory_xact_lock(hashtext('dsp_ats.last_admin_guard'));

  if exists (select 1 from public.members where role = 'admin' and status = 'approved') then
    raise exception 'An admin already exists' using errcode = 'P0001';
  end if;

  select user_id into v_uid from public.profiles where email = lower(btrim(p_email));
  if v_uid is null then
    raise exception 'No user with that email. Sign in once first.' using errcode = 'P0002';
  end if;

  insert into public.members (user_id, role, status, approved_at)
  values (v_uid, 'admin', 'approved', now())
  on conflict (user_id) do update
    set role = 'admin', status = 'approved', approved_at = now(), approved_by = null
  returning * into v_row;

  perform private.audit('member.bootstrap_admin', 'members', v_row.id,
    jsonb_build_object('email', lower(btrim(p_email))));
  return v_row;
end;
$$;

revoke all on function public.request_active_access(text, text) from public, anon;
revoke all on function public.approve_member(uuid) from public, anon;
revoke all on function public.revoke_member(uuid) from public, anon;
revoke all on function public.set_member_role(uuid, public.member_role) from public, anon;
revoke all on function public.set_new_initiate(uuid, boolean) from public, anon;
revoke all on function public.bootstrap_admin(text) from public, anon, authenticated;

grant execute on function public.request_active_access(text, text) to authenticated;
grant execute on function public.approve_member(uuid) to authenticated;
grant execute on function public.revoke_member(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, public.member_role) to authenticated;
grant execute on function public.set_new_initiate(uuid, boolean) to authenticated;
grant execute on function public.bootstrap_admin(text) to service_role;

-- ---------------------------------------------------------------------------
-- RLS self check, used by the test suite. Service role only.
-- Lists every table in public with its RLS flag and policy count.
-- ---------------------------------------------------------------------------

create or replace function public.rls_report()
returns table (table_name text, rls_enabled boolean, policy_count int)
language sql
stable
security definer
set search_path = ''
as $$
  select c.relname::text,
         c.relrowsecurity,
         (select count(*)::int from pg_catalog.pg_policies p
           where p.schemaname = 'public' and p.tablename = c.relname)
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p')
  order by 1;
$$;

revoke all on function public.rls_report() from public, anon, authenticated;
grant execute on function public.rls_report() to service_role;

-- ---------------------------------------------------------------------------
-- Function privileges in private: nothing by default, then only what policies need.
-- ---------------------------------------------------------------------------

revoke all on all functions in schema private from public;
grant execute on function private.my_member_id() to authenticated, service_role;
grant execute on function private.is_member() to authenticated, service_role;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.is_approved_member_user(uuid) to authenticated, service_role;
