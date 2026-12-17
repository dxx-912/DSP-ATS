-- Test cycles: fake rush cycles with fake personas, sandboxed from the real cycle.
--
-- How the sandbox works
--   * Every "active cycle" rule already goes through private.active_cycle_id().
--     It now resolves per user:
--       - a test persona  -> their own test cycle (never the real one)
--       - a real admin who turned on "admin view" of a test cycle -> that test cycle
--       - everyone else   -> the one real active cycle
--   * Test cycles are status 'active' with is_test = true. The "one active cycle"
--     rule now applies to real cycles only.
--   * Personas use reserved @dsp.test emails. The auth trigger accepts one only if
--     a test_personas row reserved it first, and the login form still rejects it,
--     so the only way into a persona is an admin's audited act-as on the server.
--   * Personas are never admins: admins read every cycle and manage real members.
--   * Real members and personas cannot read each other's profiles.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

alter table public.cycles
  add column is_test boolean not null default false,
  add column test_config jsonb,
  add constraint cycles_test_config_only_for_tests check (is_test or test_config is null);

alter table public.profiles
  add column is_test boolean not null default false;

drop index public.cycles_one_active;
create unique index cycles_one_active on public.cycles ((true)) where status = 'active' and not is_test;

-- ---------------------------------------------------------------------------
-- test_personas: who is fake, and which test cycle they live in
-- ---------------------------------------------------------------------------

create type public.test_persona_kind as enum ('rushee', 'active', 'pending', 'new_user');

create table public.test_personas (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  email text not null unique check (email = lower(email) and email ~ '^[a-z0-9.+-]+@dsp\.test$'),
  user_id uuid unique references public.profiles (user_id) on delete cascade,
  kind public.test_persona_kind not null,
  persona_key text check (persona_key ~ '^[a-z0-9-]{1,40}$'),
  label text check (char_length(label) <= 120),
  sort int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, persona_key)
);

create index test_personas_cycle_idx on public.test_personas (cycle_id, sort);

create trigger test_personas_updated_at
  before update on public.test_personas
  for each row execute function private.set_updated_at();

-- A real admin's "admin view" of a test cycle. Private: read only by the functions below.
create table private.admin_test_focus (
  user_id uuid primary key references auth.users (id) on delete cascade,
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table private.admin_test_focus enable row level security;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The caller's test cycle if they are a persona, else null.
create or replace function private.my_test_cycle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tp.cycle_id from public.test_personas tp where tp.user_id = auth.uid();
$$;

create or replace function private.is_test_persona()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.test_personas tp where tp.user_id = auth.uid());
$$;

-- True if the given user lives in the same world as the caller: both real, or
-- both personas of the same test cycle.
create or replace function private.same_world(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select tp.cycle_id from public.test_personas tp where tp.user_id = p_user_id)
         is not distinct from private.my_test_cycle_id();
$$;

-- Replaces the Phase 1 version. Every active cycle rule goes through this.
create or replace function private.active_cycle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_test_persona() then (
      select c.id
      from public.test_personas tp
      join public.cycles c on c.id = tp.cycle_id
      where tp.user_id = auth.uid() and c.status = 'active' and c.is_test
    )
    else coalesce(
      (
        select c.id
        from private.admin_test_focus f
        join public.cycles c on c.id = f.cycle_id
        where f.user_id = auth.uid() and c.status = 'active' and c.is_test and private.is_admin()
      ),
      (select c.id from public.cycles c where c.status = 'active' and not c.is_test limit 1)
    )
  end;
$$;

-- Admin, and a real person. Personas are never admins, but check anyway.
create or replace function private.require_real_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if private.is_test_persona() then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Sign in: reserved persona emails pass the UCLA trigger, nothing else changes.
-- is_allowed_email (the login form check) still accepts UCLA addresses only.
-- ---------------------------------------------------------------------------

create or replace function private.enforce_email_domain()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.email_domain_allowed(new.email)
     and not exists (select 1 from public.test_personas tp where tp.email = lower(new.email)) then
    raise exception 'Only UCLA email addresses can sign in'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Personas can never hold the admin role.
create or replace function private.block_persona_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'admin' and exists (select 1 from public.test_personas tp where tp.user_id = new.user_id) then
    raise exception 'Test personas cannot be admins' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger members_block_persona_admin
  before insert or update of role, user_id on public.members
  for each row execute function private.block_persona_admin();

-- A real user can never be turned into a persona by linking their account.
create or replace function private.guard_persona_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.user_id is not null
     and (tg_op = 'INSERT' or new.user_id is distinct from old.user_id)
     and not exists (select 1 from auth.users u where u.id = new.user_id and lower(u.email) = new.email) then
    raise exception 'Persona user must own the reserved email' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger test_personas_guard_link
  before insert or update of user_id, email on public.test_personas
  for each row execute function private.guard_persona_link();

-- ---------------------------------------------------------------------------
-- Policies that cross worlds
-- ---------------------------------------------------------------------------

-- Members read approved members' profiles, but only in their own world.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or (
      (select private.is_member())
      and private.is_approved_member_user(profiles.user_id)
      and private.same_world(profiles.user_id)
    )
  );

alter table public.test_personas enable row level security;
revoke all on table public.test_personas from anon, authenticated;
grant select on table public.test_personas to authenticated;

-- Real admins see every persona. A persona sees only their own row. Writes are service role only.
create policy test_personas_select on public.test_personas
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Existing functions that picked "the" active cycle by status
-- ---------------------------------------------------------------------------

create or replace function public.registration_status()
returns table (cycle_id uuid, cycle_name text, registration_open boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.registration_open
  from public.cycles c
  where c.id = private.active_cycle_id() and auth.uid() is not null;
$$;

create or replace function public.register_rushee(
  p_full_name text,
  p_preferred_name text,
  p_pronouns text,
  p_phone text,
  p_year text,
  p_major text
)
returns public.rushees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_cycle public.cycles;
  v_row public.rushees;
  v_template public.status_templates;
begin
  if v_uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if private.clean(p_full_name, 120) is null then
    raise exception 'Full name is required' using errcode = '22023';
  end if;
  if private.clean(p_phone, 30) is null then
    raise exception 'Phone is required' using errcode = '22023';
  end if;

  select * into v_cycle from public.cycles where id = private.active_cycle_id();
  if v_cycle.id is null or not v_cycle.registration_open then
    raise exception 'Registration is not open' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.members where user_id = v_uid) then
    raise exception 'Members cannot register as rushees' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rushees where user_id = v_uid and cycle_id = v_cycle.id) then
    raise exception 'You are already registered' using errcode = 'P0001';
  end if;

  update public.profiles
     set full_name = private.clean(p_full_name, 120),
         preferred_name = private.clean(p_preferred_name, 80),
         pronouns = private.clean(p_pronouns, 40),
         phone = private.clean(p_phone, 30)
   where user_id = v_uid;

  insert into public.rushees (cycle_id, user_id, year, major)
  values (v_cycle.id, v_uid, p_year, btrim(p_major))
  returning * into v_row;

  insert into public.rushee_pipeline (rushee_id) values (v_row.id);

  select * into v_template from public.status_templates
   where cycle_id = v_cycle.id and status = 'registered';
  insert into public.rushee_releases (rushee_id, released_status, released_round, title, message)
  values (v_row.id, 'registered', 2,
          coalesce(v_template.title, 'You''re registered'),
          coalesce(v_template.body, ''));

  return v_row;
end;
$$;

-- Real cycles only. Test cycles are created active and deleted, never activated.
create or replace function public.activate_cycle(p_cycle_id uuid)
returns public.cycles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.cycles;
begin
  perform private.require_admin();
  if exists (select 1 from public.cycles where status = 'active' and not is_test and id <> p_cycle_id) then
    raise exception 'Close the current cycle first' using errcode = 'P0001';
  end if;
  update public.cycles set status = 'active'
   where id = p_cycle_id and status = 'draft' and not is_test
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only a draft cycle can be activated' using errcode = 'P0002';
  end if;
  perform private.audit('cycle.activate', 'cycles', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

create or replace function public.close_cycle(p_cycle_id uuid)
returns public.cycles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.cycles;
begin
  perform private.require_admin();
  update public.cycles set status = 'closed', registration_open = false
   where id = p_cycle_id and status = 'active' and not is_test
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only the active cycle can be closed' using errcode = 'P0002';
  end if;
  perform private.audit('cycle.close', 'cycles', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- Approved members of the event's own world: real members for a real cycle,
-- that cycle's personas for a test cycle.
create or replace function public.event_participation(p_event_id uuid)
returns table (voters int, members int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(distinct v.voter_member_id)::int from public.votes v where v.event_id = e.id),
    (select count(*)::int from public.members m
      where m.status = 'approved'
        and (select tp.cycle_id from public.test_personas tp where tp.user_id = m.user_id)
            is not distinct from (case when c.is_test then c.id end))
  from public.events e
  join public.cycles c on c.id = e.cycle_id
  where e.id = p_event_id
    and (
      private.is_admin()
      or (private.is_member() and e.voting_state = 'closed' and e.cycle_id = private.active_cycle_id())
    );
$$;

-- ---------------------------------------------------------------------------
-- Test cycle functions. Real admins only. People and activity are filled in by
-- server code with the service role after these succeed.
-- ---------------------------------------------------------------------------

-- The cycle the caller works in. The app uses this instead of filtering on status.
create or replace function public.my_cycle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select private.active_cycle_id();
$$;

create or replace function public.create_test_cycle(p_name text, p_config jsonb)
returns public.cycles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.cycles;
begin
  perform private.require_real_admin();
  if jsonb_typeof(p_config) is distinct from 'object' then
    raise exception 'Invalid config' using errcode = '22023';
  end if;
  insert into public.cycles (name, status, registration_open, is_test, test_config)
  values (btrim(p_name), 'active', true, true, p_config)
  returning * into v_row;
  perform private.insert_default_events(v_row.id);
  perform private.insert_default_templates(v_row.id);
  perform private.audit('test_cycle.create', 'cycles', v_row.id,
    jsonb_build_object('name', v_row.name, 'config', p_config));
  return v_row;
end;
$$;

-- Deletes a test cycle, its personas' accounts and everything they made.
-- Storage objects are removed by the server before this runs.
create or replace function public.delete_test_cycle(p_cycle_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle public.cycles;
  v_users int;
begin
  perform private.require_real_admin();
  select * into v_cycle from public.cycles where id = p_cycle_id for update;
  if v_cycle.id is null or not v_cycle.is_test then
    raise exception 'Not a test cycle' using errcode = 'P0002';
  end if;

  delete from public.votes v using public.events e where v.event_id = e.id and e.cycle_id = p_cycle_id;
  delete from public.check_ins ci using public.events e where ci.event_id = e.id and e.cycle_id = p_cycle_id;

  delete from auth.users u
   using public.test_personas tp
   where tp.user_id = u.id and tp.cycle_id = p_cycle_id;
  get diagnostics v_users = row_count;

  delete from public.cycles where id = p_cycle_id;

  perform private.audit('test_cycle.delete', 'cycles', p_cycle_id,
    jsonb_build_object('name', v_cycle.name, 'personas_deleted', v_users));
end;
$$;

-- Audit trail for stage changes and simulated activity on a test cycle.
create or replace function public.log_test_cycle_event(p_cycle_id uuid, p_action text, p_details jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_real_admin();
  if p_action not in ('populate', 'set_stage', 'simulate') then
    raise exception 'Unknown action' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cycles where id = p_cycle_id and is_test) then
    raise exception 'Not a test cycle' using errcode = 'P0002';
  end if;
  perform private.audit('test_cycle.' || p_action, 'cycles', p_cycle_id, coalesce(p_details, '{}'::jsonb));
end;
$$;

-- Logs an admin stepping into a persona and returns the persona's email, which the
-- server needs to start the session. Refuses anything that is not a persona.
create or replace function public.log_test_act_as(p_persona_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_persona public.test_personas;
begin
  perform private.require_real_admin();
  select * into v_persona from public.test_personas where user_id = p_persona_user_id;
  if v_persona.id is null then
    raise exception 'Not a test persona' using errcode = 'P0002';
  end if;
  perform private.audit('test_cycle.act_as', 'profiles', p_persona_user_id,
    jsonb_build_object('cycle_id', v_persona.cycle_id, 'kind', v_persona.kind, 'persona_key', v_persona.persona_key));
  return v_persona.email;
end;
$$;

-- Admin view: point the caller's own member screens at a test cycle, or back (null).
create or replace function public.set_test_focus(p_cycle_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_real_admin();
  if p_cycle_id is null then
    delete from private.admin_test_focus where user_id = auth.uid();
    perform private.audit('test_cycle.focus_off', null, null, '{}'::jsonb);
    return;
  end if;
  if not exists (select 1 from public.cycles where id = p_cycle_id and is_test and status = 'active') then
    raise exception 'Not a test cycle' using errcode = 'P0002';
  end if;
  insert into private.admin_test_focus (user_id, cycle_id) values (auth.uid(), p_cycle_id)
  on conflict (user_id) do update set cycle_id = excluded.cycle_id, created_at = now();
  perform private.audit('test_cycle.focus_on', 'cycles', p_cycle_id, '{}'::jsonb);
end;
$$;

-- For the test banner: is the caller a persona, or an admin viewing a test cycle?
create or replace function public.my_test_context()
returns table (mode text, cycle_id uuid, cycle_name text, persona_kind public.test_persona_kind, persona_label text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'persona', c.id, c.name, tp.kind, tp.label
  from public.test_personas tp
  join public.cycles c on c.id = tp.cycle_id
  where tp.user_id = auth.uid()
  union all
  select 'admin_focus', c.id, c.name, null, null
  from private.admin_test_focus f
  join public.cycles c on c.id = f.cycle_id
  where f.user_id = auth.uid() and c.status = 'active' and private.is_admin();
$$;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function public.my_cycle_id() from public, anon;
revoke all on function public.create_test_cycle(text, jsonb) from public, anon;
revoke all on function public.delete_test_cycle(uuid) from public, anon;
revoke all on function public.log_test_cycle_event(uuid, text, jsonb) from public, anon;
revoke all on function public.log_test_act_as(uuid) from public, anon;
revoke all on function public.set_test_focus(uuid) from public, anon;
revoke all on function public.my_test_context() from public, anon;

grant execute on function public.my_cycle_id() to authenticated;
grant execute on function public.create_test_cycle(text, jsonb) to authenticated;
grant execute on function public.delete_test_cycle(uuid) to authenticated;
grant execute on function public.log_test_cycle_event(uuid, text, jsonb) to authenticated;
grant execute on function public.log_test_act_as(uuid) to authenticated;
grant execute on function public.set_test_focus(uuid) to authenticated;
grant execute on function public.my_test_context() to authenticated;

revoke all on all functions in schema private from public;
grant execute on function private.my_member_id() to authenticated, service_role;
grant execute on function private.is_member() to authenticated, service_role;
grant execute on function private.is_admin() to authenticated, service_role;
grant execute on function private.is_approved_member_user(uuid) to authenticated, service_role;
grant execute on function private.active_cycle_id() to authenticated, service_role;
grant execute on function private.my_rushee_id() to authenticated, service_role;
grant execute on function private.is_active_cycle_rushee_user(uuid) to authenticated, service_role;
grant execute on function private.rushee_in_active_cycle(uuid) to authenticated, service_role;
grant execute on function private.event_in_active_cycle(uuid) to authenticated, service_role;
grant execute on function private.rushee_edit_open(uuid) to authenticated, service_role;
grant execute on function private.my_test_cycle_id() to authenticated, service_role;
grant execute on function private.is_test_persona() to authenticated, service_role;
grant execute on function private.same_world(uuid) to authenticated, service_role;
