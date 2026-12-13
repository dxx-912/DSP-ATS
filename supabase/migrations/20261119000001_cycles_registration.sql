-- Phase 1: cycles, events, status templates, rushees (split in three), photos bucket.
-- Also creates check_ins and votes with read policies only, so the demo seed can
-- fill them. Their write paths (self check-in, cast_vote) arrive in Phases 2 and 3.

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------

create type public.cycle_status as enum ('draft', 'active', 'closed');
create type public.voting_state as enum ('not_started', 'open', 'closed');
create type public.rushee_internal_status as enum ('active', 'cut', 'bid', 'no_bid');
create type public.released_status as enum (
  'registered',
  'invited_next_round',
  'not_moving_forward',
  'application_open',
  'interview_booked',
  'final_decision'
);
create type public.checkin_method as enum ('self', 'manual');

-- ---------------------------------------------------------------------------
-- cycles
-- ---------------------------------------------------------------------------

create table public.cycles (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(btrim(name)) between 1 and 60),
  status public.cycle_status not null default 'draft',
  registration_open boolean not null default false,
  scoring_locked boolean not null default false,
  settings jsonb not null default '{"slot_minutes": 30, "interviewers_per_slot": 2}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Only one active cycle at a time.
create unique index cycles_one_active on public.cycles ((true)) where status = 'active';

create trigger cycles_updated_at
  before update on public.cycles
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------

create table public.events (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  round_number int not null check (round_number between 1 and 5),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  starts_at timestamptz,
  ends_at timestamptz,
  location text check (char_length(location) <= 120),
  voting_enabled boolean not null default false,
  vote_budget int not null default 3 check (vote_budget between 1 and 20),
  voting_state public.voting_state not null default 'not_started',
  checkin_open boolean not null default false,
  checkin_code text check (checkin_code ~ '^[A-Z0-9]{4,8}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, round_number),
  check (starts_at is null or ends_at is null or ends_at > starts_at)
);

create trigger events_updated_at
  before update on public.events
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- status_templates: what rushees see in the portal for each released status
-- ---------------------------------------------------------------------------

create table public.status_templates (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  status public.released_status not null,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null check (char_length(body) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, status)
);

create trigger status_templates_updated_at
  before update on public.status_templates
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- rushees, split in three (see docs/data-model.md)
-- ---------------------------------------------------------------------------

create table public.rushees (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  user_id uuid not null references public.profiles (user_id) on delete cascade,
  year text not null check (year in ('First year', 'Second year', 'Third year', 'Fourth year', 'Fifth year or more')),
  major text not null check (char_length(btrim(major)) between 1 and 80),
  registration_photo_path text,
  prior_rushee_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, user_id)
);

create index rushees_user_idx on public.rushees (user_id);

create trigger rushees_updated_at
  before update on public.rushees
  for each row execute function private.set_updated_at();

-- Internal. Never readable by rushees.
create table public.rushee_pipeline (
  rushee_id uuid primary key references public.rushees (id) on delete cascade,
  current_round int not null default 1 check (current_round between 1 and 5),
  internal_status public.rushee_internal_status not null default 'active',
  cut_after_round int check (cut_after_round between 1 and 5),
  votable_overrides uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger rushee_pipeline_updated_at
  before update on public.rushee_pipeline
  for each row execute function private.set_updated_at();

-- What the rushee sees. released_round is the furthest round they have been
-- invited to, which drives "next event" in the portal without exposing the pipeline.
create table public.rushee_releases (
  rushee_id uuid primary key references public.rushees (id) on delete cascade,
  released_status public.released_status not null default 'registered',
  released_round int not null default 2 check (released_round between 1 and 5),
  title text not null,
  message text not null,
  released_at timestamptz not null default now(),
  released_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger rushee_releases_updated_at
  before update on public.rushee_releases
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- check_ins and votes (tables and reads now, write functions in Phases 2 and 3)
-- ---------------------------------------------------------------------------

create table public.check_ins (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete restrict,
  rushee_id uuid not null references public.rushees (id) on delete cascade,
  checked_in_by uuid references public.members (id) on delete set null,
  method public.checkin_method not null default 'self',
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, rushee_id)
);

create index check_ins_rushee_idx on public.check_ins (rushee_id);

create trigger check_ins_updated_at
  before update on public.check_ins
  for each row execute function private.set_updated_at();

create table public.votes (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.events (id) on delete restrict,
  voter_member_id uuid not null references public.members (id) on delete cascade,
  rushee_id uuid not null references public.rushees (id) on delete cascade,
  count int not null check (count >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, voter_member_id, rushee_id)
);

create index votes_event_idx on public.votes (event_id);

create trigger votes_updated_at
  before update on public.votes
  for each row execute function private.set_updated_at();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function private.active_cycle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.cycles where status = 'active' limit 1;
$$;

-- The caller's rushee id in the active cycle, else null.
create or replace function private.my_rushee_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id from public.rushees r
  where r.user_id = auth.uid() and r.cycle_id = private.active_cycle_id();
$$;

create or replace function private.is_active_cycle_rushee_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rushees r
    where r.user_id = p_user_id and r.cycle_id = private.active_cycle_id()
  );
$$;

create or replace function private.rushee_in_active_cycle(p_rushee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rushees r
    where r.id = p_rushee_id and r.cycle_id = private.active_cycle_id()
  );
$$;

create or replace function private.event_in_active_cycle(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = p_event_id and e.cycle_id = private.active_cycle_id()
  );
$$;

-- Rushees can edit their profile until Round 3 starts.
create or replace function private.rushee_edit_open(p_cycle_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.events e
    where e.cycle_id = p_cycle_id and e.round_number >= 3
      and e.starts_at is not null and e.starts_at <= now()
  );
$$;

-- ---------------------------------------------------------------------------
-- Privileges and RLS
-- ---------------------------------------------------------------------------

alter table public.cycles enable row level security;
alter table public.events enable row level security;
alter table public.status_templates enable row level security;
alter table public.rushees enable row level security;
alter table public.rushee_pipeline enable row level security;
alter table public.rushee_releases enable row level security;
alter table public.check_ins enable row level security;
alter table public.votes enable row level security;

revoke all on table
  public.cycles, public.events, public.status_templates, public.rushees,
  public.rushee_pipeline, public.rushee_releases, public.check_ins, public.votes
from anon, authenticated;

-- Reads. events.checkin_code is left out on purpose: nobody reads it directly.
grant select on table public.cycles to authenticated;
grant select (id, cycle_id, round_number, name, starts_at, ends_at, location, voting_enabled,
              vote_budget, voting_state, checkin_open, created_at, updated_at)
  on table public.events to authenticated;
grant select on table public.status_templates to authenticated;
grant select on table public.rushees to authenticated;
grant select on table public.rushee_pipeline to authenticated;
grant select on table public.rushee_releases to authenticated;
grant select on table public.check_ins to authenticated;
grant select on table public.votes to authenticated;

-- Admin edits to setup data. Policies below limit these to admins.
grant update (name, registration_open, settings) on table public.cycles to authenticated;
grant insert (cycle_id, round_number, name, starts_at, ends_at, location, voting_enabled, vote_budget)
  on table public.events to authenticated;
grant update (name, starts_at, ends_at, location, voting_enabled, vote_budget)
  on table public.events to authenticated;
grant delete on table public.events to authenticated;
grant update (title, body) on table public.status_templates to authenticated;

-- cycles: admins see all. Members and rushees see the active cycle only.
create policy cycles_select on public.cycles
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      id = (select private.active_cycle_id())
      and ((select private.is_member()) or (select private.my_rushee_id()) is not null)
    )
  );

create policy cycles_update on public.cycles
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy events_select on public.events
  for select to authenticated
  using (
    (select private.is_admin())
    or (
      cycle_id = (select private.active_cycle_id())
      and ((select private.is_member()) or (select private.my_rushee_id()) is not null)
    )
  );

create policy events_insert on public.events
  for insert to authenticated
  with check ((select private.is_admin()));

create policy events_update on public.events
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy events_delete on public.events
  for delete to authenticated
  using ((select private.is_admin()));

create policy status_templates_select on public.status_templates
  for select to authenticated
  using ((select private.is_admin()));

create policy status_templates_update on public.status_templates
  for update to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create policy rushees_select on public.rushees
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.is_admin())
    or ((select private.is_member()) and cycle_id = (select private.active_cycle_id()))
  );

create policy rushee_pipeline_select on public.rushee_pipeline
  for select to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_member()) and private.rushee_in_active_cycle(rushee_id))
  );

create policy rushee_releases_select on public.rushee_releases
  for select to authenticated
  using (
    rushee_id = (select private.my_rushee_id())
    or (select private.is_admin())
    or ((select private.is_member()) and private.rushee_in_active_cycle(rushee_id))
  );

create policy check_ins_select on public.check_ins
  for select to authenticated
  using (
    rushee_id = (select private.my_rushee_id())
    or (select private.is_admin())
    or ((select private.is_member()) and private.event_in_active_cycle(event_id))
  );

-- Individual votes: only your own. Admins included.
create policy votes_select on public.votes
  for select to authenticated
  using (voter_member_id = (select private.my_member_id()));

-- profiles: members can now also read profiles of rushees in the active cycle.
create policy profiles_select_rushees on public.profiles
  for select to authenticated
  using (
    (select private.is_member())
    and private.is_active_cycle_rushee_user(profiles.user_id)
  );

-- ---------------------------------------------------------------------------
-- Defaults for a new cycle
-- ---------------------------------------------------------------------------

create or replace function private.insert_default_templates(p_cycle_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.status_templates (cycle_id, status, title, body) values
    (p_cycle_id, 'registered', 'You''re registered',
     'Thanks for registering for rush. Both open houses are open to everyone, so come to as many as you can. We can''t wait to meet you.'),
    (p_cycle_id, 'invited_next_round', 'You''re invited to the next round',
     'We enjoyed getting to know you and would love to see you at our next event. Details are below.'),
    (p_cycle_id, 'not_moving_forward', 'Thank you for rushing',
     'Thank you for spending time with us. We are not able to move forward with your candidacy this cycle. We hope to see you around campus, and you are always welcome to rush again.'),
    (p_cycle_id, 'application_open', 'Your application is open',
     'You''re invited to apply. Complete your application and book an interview time before the deadline.'),
    (p_cycle_id, 'interview_booked', 'Your interview is booked',
     'You''re all set. Your interview time and room are below. Please arrive five minutes early.'),
    (p_cycle_id, 'final_decision', 'Final decision',
     'Thank you for going through rush with us. A member of the chapter will reach out to you directly.');
$$;

create or replace function private.insert_default_events(p_cycle_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.events (cycle_id, round_number, name, voting_enabled, vote_budget) values
    (p_cycle_id, 1, 'Meet the Chapter', true, 3),
    (p_cycle_id, 2, 'Social Night', true, 3),
    (p_cycle_id, 3, 'Professional Night', true, 3),
    (p_cycle_id, 4, 'Aftermath', false, 3),
    (p_cycle_id, 5, 'Bid Interviews', false, 3);
$$;

-- ---------------------------------------------------------------------------
-- Admin cycle functions
-- ---------------------------------------------------------------------------

create or replace function public.create_cycle(p_name text)
returns public.cycles
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.cycles;
begin
  perform private.require_admin();
  insert into public.cycles (name) values (btrim(p_name)) returning * into v_row;
  perform private.insert_default_events(v_row.id);
  perform private.insert_default_templates(v_row.id);
  perform private.audit('cycle.create', 'cycles', v_row.id, jsonb_build_object('name', v_row.name));
  return v_row;
end;
$$;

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
  if exists (select 1 from public.cycles where status = 'active' and id <> p_cycle_id) then
    raise exception 'Close the current cycle first' using errcode = 'P0001';
  end if;
  update public.cycles set status = 'active'
   where id = p_cycle_id and status = 'draft'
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
   where id = p_cycle_id and status = 'active'
  returning * into v_row;
  if v_row.id is null then
    raise exception 'Only the active cycle can be closed' using errcode = 'P0002';
  end if;
  perform private.audit('cycle.close', 'cycles', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Registration
-- ---------------------------------------------------------------------------

-- Safe for anyone signed in: whether the active cycle takes registrations.
create or replace function public.registration_status()
returns table (cycle_id uuid, cycle_name text, registration_open boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, c.name, c.registration_open
  from public.cycles c
  where c.status = 'active' and auth.uid() is not null;
$$;

create or replace function private.clean(p text, p_max int)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(nullif(btrim(p), ''), p_max);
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

  select * into v_cycle from public.cycles where status = 'active';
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

create or replace function public.update_my_rushee_profile(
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
  v_id uuid := private.my_rushee_id();
  v_row public.rushees;
begin
  if v_id is null then
    raise exception 'Not registered' using errcode = '42501';
  end if;
  if not private.rushee_edit_open(private.active_cycle_id()) then
    raise exception 'Profile edits are closed' using errcode = 'P0001';
  end if;
  if private.clean(p_full_name, 120) is null or private.clean(p_phone, 30) is null then
    raise exception 'Name and phone are required' using errcode = '22023';
  end if;

  update public.profiles
     set full_name = private.clean(p_full_name, 120),
         preferred_name = private.clean(p_preferred_name, 80),
         pronouns = private.clean(p_pronouns, 40),
         phone = private.clean(p_phone, 30)
   where user_id = auth.uid();

  update public.rushees set year = p_year, major = btrim(p_major)
   where id = v_id
  returning * into v_row;
  return v_row;
end;
$$;

-- Points the rushee's registration photo at an object they uploaded to their own folder.
create or replace function public.set_my_registration_photo(p_path text)
returns public.rushees
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.my_rushee_id();
  v_cycle uuid := private.active_cycle_id();
  v_row public.rushees;
begin
  if v_id is null then
    raise exception 'Not registered' using errcode = '42501';
  end if;
  if not private.rushee_edit_open(v_cycle) then
    raise exception 'Profile edits are closed' using errcode = 'P0001';
  end if;
  if p_path !~ ('^' || v_cycle::text || '/' || v_id::text || '/registration-[a-z0-9-]+\.(jpg|png|webp)$') then
    raise exception 'Invalid photo path' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'photos' and o.name = p_path) then
    raise exception 'Upload the photo first' using errcode = 'P0002';
  end if;

  update public.rushees set registration_photo_path = p_path where id = v_id
  returning * into v_row;
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vote tallies. Individual votes are never returned.
-- ---------------------------------------------------------------------------

-- Totals per rushee, only once voting is closed. Members and admins, active cycle.
create or replace function public.event_tallies(p_event_id uuid)
returns table (rushee_id uuid, total int)
language sql
stable
security definer
set search_path = ''
as $$
  select v.rushee_id, sum(v.count)::int
  from public.votes v
  join public.events e on e.id = v.event_id
  where v.event_id = p_event_id
    and e.voting_state = 'closed'
    and (
      private.is_admin()
      or (private.is_member() and e.cycle_id = private.active_cycle_id())
    )
  group by v.rushee_id;
$$;

-- How many members have voted. Admins any time; members once closed.
create or replace function public.event_participation(p_event_id uuid)
returns table (voters int, members int)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(distinct v.voter_member_id)::int from public.votes v where v.event_id = e.id),
    (select count(*)::int from public.members m where m.status = 'approved')
  from public.events e
  where e.id = p_event_id
    and (
      private.is_admin()
      or (private.is_member() and e.voting_state = 'closed' and e.cycle_id = private.active_cycle_id())
    );
$$;

-- ---------------------------------------------------------------------------
-- Members and rushees are separate people
-- ---------------------------------------------------------------------------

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
  if private.is_active_cycle_rushee_user(v_uid) then
    raise exception 'Rushees cannot request member access' using errcode = 'P0001';
  end if;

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

-- ---------------------------------------------------------------------------
-- Storage: photos bucket, private
-- Path: {cycle_id}/{rushee_id}/{file}
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy photos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'photos'
    and (
      (select private.is_admin())
      or (
        (storage.foldername(name))[1] = (select private.active_cycle_id())::text
        and (
          (select private.is_member())
          or (storage.foldername(name))[2] = (select private.my_rushee_id())::text
        )
      )
    )
  );

-- Rushees upload their own registration photo while edits are open.
create policy photos_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'photos'
    and (
      (select private.is_admin())
      or (
        (storage.foldername(name))[1] = (select private.active_cycle_id())::text
        and (storage.foldername(name))[2] = (select private.my_rushee_id())::text
        and storage.filename(name) like 'registration-%'
        and (select private.rushee_edit_open(private.active_cycle_id()))
      )
    )
  );

create policy photos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'photos' and (select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------

revoke all on function public.create_cycle(text) from public, anon;
revoke all on function public.activate_cycle(uuid) from public, anon;
revoke all on function public.close_cycle(uuid) from public, anon;
revoke all on function public.registration_status() from public, anon;
revoke all on function public.register_rushee(text, text, text, text, text, text) from public, anon;
revoke all on function public.update_my_rushee_profile(text, text, text, text, text, text) from public, anon;
revoke all on function public.set_my_registration_photo(text) from public, anon;
revoke all on function public.event_tallies(uuid) from public, anon;
revoke all on function public.event_participation(uuid) from public, anon;

grant execute on function public.create_cycle(text) to authenticated;
grant execute on function public.activate_cycle(uuid) to authenticated;
grant execute on function public.close_cycle(uuid) to authenticated;
grant execute on function public.registration_status() to authenticated;
grant execute on function public.register_rushee(text, text, text, text, text, text) to authenticated;
grant execute on function public.update_my_rushee_profile(text, text, text, text, text, text) to authenticated;
grant execute on function public.set_my_registration_photo(text) to authenticated;
grant execute on function public.event_tallies(uuid) to authenticated;
grant execute on function public.event_participation(uuid) to authenticated;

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
