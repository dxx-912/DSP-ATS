-- Access fixes from docs/flow-audit.md.
--   1. Nobody reaches the photos bucket directly. The server makes links that last
--      minutes, after the database says the caller may see the photo.
--   2. Admins read the current cycle and the two before it, nothing older.
--   3. The Round 3 edit lock also holds against direct updates to profiles.
--   4. Event edits and deletions are logged. Once voting has opened for a round, its
--      vote budget is fixed and it cannot be deleted.
--   5. A cycle cannot be activated until Round 3 has a start time.

-- ---------------------------------------------------------------------------
-- 1. Photos
-- ---------------------------------------------------------------------------

-- With a select policy, any signed in user who could see a photo could also make
-- their own link to it, lasting as long as they liked. With no policies on the
-- bucket, only the server (service role) can read, link, upload or delete.
drop policy photos_select on storage.objects;
drop policy photos_insert on storage.objects;
drop policy photos_delete on storage.objects;

-- ---------------------------------------------------------------------------
-- 2. Which cycles an admin can read
-- ---------------------------------------------------------------------------

alter table public.cycles add column activated_at timestamptz;

update public.cycles c
   set activated_at = coalesce((select min(e.starts_at) from public.events e where e.cycle_id = c.id), c.created_at)
 where c.status <> 'draft';

create or replace function private.set_activated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.status <> 'draft' and new.activated_at is null then
    new.activated_at := now();
  end if;
  return new;
end;
$$;

create trigger cycles_set_activated_at
  before insert or update of status on public.cycles
  for each row execute function private.set_activated_at();

-- Empty for anyone who is not an admin. The current real cycle and the two before it,
-- plus drafts and test cycles, which hold no past rushees.
create or replace function private.admin_cycle_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.cycles c
  where (select private.is_admin())
    and (
      c.is_test
      or c.status = 'draft'
      or c.id in (
        select x.id from public.cycles x
        where not x.is_test and x.status <> 'draft'
        order by (x.status = 'active') desc, x.activated_at desc, x.created_at desc
        limit 3
      )
    );
$$;

create or replace function private.admin_event_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.events e where e.cycle_id in (select private.admin_cycle_ids());
$$;

create or replace function private.admin_rushee_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id from public.rushees r where r.cycle_id in (select private.admin_cycle_ids());
$$;

-- People who only ever rushed in cycles an admin can no longer read.
create or replace function private.admin_hidden_user_ids()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.user_id from public.rushees r
  where not exists (select 1 from public.members m where m.user_id = r.user_id)
  group by r.user_id
  having bool_and(r.cycle_id not in (select private.admin_cycle_ids()));
$$;

drop policy cycles_select on public.cycles;
create policy cycles_select on public.cycles
  for select to authenticated
  using (
    id in (select private.admin_cycle_ids())
    or (
      id = (select private.active_cycle_id())
      and ((select private.is_member()) or (select private.my_rushee_id()) is not null)
    )
  );

drop policy cycles_update on public.cycles;
create policy cycles_update on public.cycles
  for update to authenticated
  using (id in (select private.admin_cycle_ids()))
  with check ((select private.is_admin()));

drop policy events_select on public.events;
create policy events_select on public.events
  for select to authenticated
  using (
    cycle_id in (select private.admin_cycle_ids())
    or (
      cycle_id = (select private.active_cycle_id())
      and ((select private.is_member()) or (select private.my_rushee_id()) is not null)
    )
  );

drop policy events_insert on public.events;
create policy events_insert on public.events
  for insert to authenticated
  with check (cycle_id in (select private.admin_cycle_ids()));

drop policy events_update on public.events;
create policy events_update on public.events
  for update to authenticated
  using (cycle_id in (select private.admin_cycle_ids()))
  with check (cycle_id in (select private.admin_cycle_ids()));

drop policy events_delete on public.events;
create policy events_delete on public.events
  for delete to authenticated
  using (cycle_id in (select private.admin_cycle_ids()));

drop policy status_templates_select on public.status_templates;
create policy status_templates_select on public.status_templates
  for select to authenticated
  using (cycle_id in (select private.admin_cycle_ids()));

drop policy status_templates_update on public.status_templates;
create policy status_templates_update on public.status_templates
  for update to authenticated
  using (cycle_id in (select private.admin_cycle_ids()))
  with check (cycle_id in (select private.admin_cycle_ids()));

drop policy rushees_select on public.rushees;
create policy rushees_select on public.rushees
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or cycle_id in (select private.admin_cycle_ids())
    or ((select private.is_member()) and cycle_id = (select private.active_cycle_id()))
  );

drop policy rushee_pipeline_select on public.rushee_pipeline;
create policy rushee_pipeline_select on public.rushee_pipeline
  for select to authenticated
  using (
    rushee_id in (select private.admin_rushee_ids())
    or ((select private.is_member()) and private.rushee_in_active_cycle(rushee_id))
  );

drop policy rushee_releases_select on public.rushee_releases;
create policy rushee_releases_select on public.rushee_releases
  for select to authenticated
  using (
    rushee_id = (select private.my_rushee_id())
    or rushee_id in (select private.admin_rushee_ids())
    or ((select private.is_member()) and private.rushee_in_active_cycle(rushee_id))
  );

drop policy check_ins_select on public.check_ins;
create policy check_ins_select on public.check_ins
  for select to authenticated
  using (
    rushee_id = (select private.my_rushee_id())
    or event_id in (select private.admin_event_ids())
    or ((select private.is_member()) and private.event_in_active_cycle(event_id))
  );

drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or ((select private.is_admin()) and user_id not in (select private.admin_hidden_user_ids()))
    or (
      (select private.is_member())
      and private.is_approved_member_user(profiles.user_id)
      and private.same_world(profiles.user_id)
    )
  );

drop policy profiles_update on public.profiles;
create policy profiles_update on public.profiles
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or ((select private.is_admin()) and user_id not in (select private.admin_hidden_user_ids()))
  )
  with check (user_id = (select auth.uid()) or (select private.is_admin()));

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
      e.cycle_id in (select private.admin_cycle_ids())
      or (private.is_member() and e.cycle_id = private.active_cycle_id())
    )
  group by v.rushee_id;
$$;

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
      e.cycle_id in (select private.admin_cycle_ids())
      or (private.is_member() and e.voting_state = 'closed' and e.cycle_id = private.active_cycle_id())
    );
$$;

-- Which of these photos the caller may open. The server asks this as the signed in
-- user, then makes short links for exactly the paths that come back.
-- Paths are {cycle_id}/{rushee_id}/{file}.
create or replace function public.readable_photos(p_paths text[])
returns setof text
language sql
stable
security definer
set search_path = ''
as $$
  select p.path
  from unnest(p_paths) as p(path)
  where p.path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[a-z0-9-]+\.(jpg|png|webp)$'
    and (
      split_part(p.path, '/', 1) in (select i::text from private.admin_cycle_ids() i)
      or (
        split_part(p.path, '/', 1) = (select private.active_cycle_id())::text
        and (
          (select private.is_member())
          or split_part(p.path, '/', 2) = (select private.my_rushee_id())::text
        )
      )
    );
$$;

-- ---------------------------------------------------------------------------
-- 3. The Round 3 edit lock on profiles
-- ---------------------------------------------------------------------------

-- Registration and member requests write the name before this person has a role in the
-- new cycle, so those two functions set app.profile_write for their own transaction.
-- Users cannot set it: the API only runs functions in the public schema.
create or replace function private.guard_profile_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle uuid;
begin
  if auth.uid() is null
     or current_setting('app.profile_write', true) = 'on'
     or (new.full_name, new.preferred_name, new.pronouns, new.phone)
        is not distinct from (old.full_name, old.preferred_name, old.pronouns, old.phone)
     or private.is_admin()
     or exists (select 1 from public.members m where m.user_id = new.user_id) then
    return new;
  end if;
  -- The latest cycle they rushed in. It stays locked after that cycle closes.
  select r.cycle_id into v_cycle
    from public.rushees r join public.cycles c on c.id = r.cycle_id
   where r.user_id = new.user_id
   order by c.activated_at desc nulls last limit 1;
  if v_cycle is not null and not private.rushee_edit_open(v_cycle) then
    raise exception 'Profile edits are closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger profiles_guard_lock
  before update on public.profiles
  for each row execute function private.guard_profile_lock();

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

  perform set_config('app.profile_write', 'on', true);
  update public.profiles
     set full_name = private.clean(p_full_name, 120),
         preferred_name = private.clean(p_preferred_name, 80),
         pronouns = private.clean(p_pronouns, 40),
         phone = private.clean(p_phone, 30)
   where user_id = v_uid;
  perform set_config('app.profile_write', 'off', true);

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

  perform set_config('app.profile_write', 'on', true);
  update public.profiles
     set full_name = v_name,
         preferred_name = nullif(btrim(p_preferred_name), '')
   where user_id = v_uid;
  perform set_config('app.profile_write', 'off', true);

  insert into public.members (user_id, role, status)
  values (v_uid, 'active', 'pending')
  returning * into v_row;

  perform private.audit('member.request_access', 'members', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Events
-- ---------------------------------------------------------------------------

create or replace function private.guard_event_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle public.cycles;
  v_opened boolean;
begin
  select * into v_cycle from public.cycles where id = old.cycle_id;
  -- The whole cycle is being deleted, and its events with it.
  if tg_op = 'DELETE' and v_cycle.id is null then
    return old;
  end if;

  v_opened := old.voting_state <> 'not_started'
              or exists (select 1 from public.votes v where v.event_id = old.id);

  if tg_op = 'DELETE' then
    if v_opened then
      raise exception 'Voting has opened for this round' using errcode = 'P0001';
    end if;
    if old.round_number = 3 and v_cycle.status = 'active' and not v_cycle.is_test then
      raise exception 'Round 3 needs a start time' using errcode = 'P0001';
    end if;
    return old;
  end if;

  if new.vote_budget <> old.vote_budget and v_opened then
    raise exception 'Voting has opened for this round' using errcode = 'P0001';
  end if;
  if old.round_number = 3 and old.starts_at is not null and new.starts_at is null
     and v_cycle.status = 'active' and not v_cycle.is_test then
    raise exception 'Round 3 needs a start time' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger events_guard_change
  before update or delete on public.events
  for each row execute function private.guard_event_change();

-- Logs what changed. Check-in changes are logged by their own functions, and the test
-- cycle engine (service role, test cycles only) logs each stage it sets.
create or replace function private.audit_event_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_changes jsonb;
  v_is_test boolean;
begin
  select c.is_test into v_is_test from public.cycles c where c.id = old.cycle_id;
  if v_is_test is null or (v_is_test and auth.uid() is null) then
    return null;
  end if;

  if tg_op = 'DELETE' then
    perform private.audit('event.delete', 'events', old.id,
      jsonb_build_object('cycle_id', old.cycle_id, 'round_number', old.round_number, 'name', old.name));
    return null;
  end if;

  select jsonb_object_agg(o.key, jsonb_build_object('from', o.value, 'to', n.value)) into v_changes
    from jsonb_each(to_jsonb(old)) o
    join jsonb_each(to_jsonb(new)) n using (key)
   where o.key in ('name', 'starts_at', 'ends_at', 'location', 'voting_enabled', 'vote_budget')
     and o.value is distinct from n.value;
  if v_changes is not null then
    perform private.audit('event.update', 'events', old.id, v_changes);
  end if;
  return null;
end;
$$;

create trigger events_audit_change
  after update or delete on public.events
  for each row execute function private.audit_event_change();

-- ---------------------------------------------------------------------------
-- 5. Activation
-- ---------------------------------------------------------------------------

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
  if not exists (
    select 1 from public.events where cycle_id = p_cycle_id and round_number = 3 and starts_at is not null
  ) then
    raise exception 'Round 3 needs a start time' using errcode = 'P0001';
  end if;
  perform private.audit('cycle.activate', 'cycles', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.readable_photos(text[]) from public, anon;
grant execute on function public.readable_photos(text[]) to authenticated;

revoke all on function private.set_activated_at() from public;
revoke all on function private.guard_profile_lock() from public;
revoke all on function private.guard_event_change() from public;
revoke all on function private.audit_event_change() from public;
revoke all on function private.admin_cycle_ids() from public;
revoke all on function private.admin_event_ids() from public;
revoke all on function private.admin_rushee_ids() from public;
revoke all on function private.admin_hidden_user_ids() from public;
grant execute on function private.admin_cycle_ids() to authenticated, service_role;
grant execute on function private.admin_event_ids() to authenticated, service_role;
grant execute on function private.admin_rushee_ids() to authenticated, service_role;
grant execute on function private.admin_hidden_user_ids() to authenticated, service_role;
