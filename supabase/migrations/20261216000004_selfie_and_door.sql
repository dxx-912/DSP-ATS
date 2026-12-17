-- Check-in with a selfie, and manual check-in at the door.
--   * Rounds 1 to 3: a self check-in needs the code and a selfie. Round 4: the code only.
--     Bid Interviews have no check-in.
--   * Admins, and the door actives they pick, can check someone in by name. No selfie.
--   * If someone cannot check in, the door gets one message, whatever the reason.

-- ---------------------------------------------------------------------------
-- Rules on the table itself, so no other path can skip them
-- ---------------------------------------------------------------------------

create or replace function private.guard_check_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_round int;
begin
  select e.round_number into v_round from public.events e where e.id = new.event_id;
  if v_round >= 5 then
    raise exception 'Bid Interviews have no check-in' using errcode = 'P0001';
  end if;
  if new.method = 'self' and v_round <= 3 and new.photo_path is null then
    raise exception 'Selfie required' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- Not on every update: check-ins from before this rule have no selfie.
create trigger check_ins_guard
  before insert or update of event_id, method, photo_path on public.check_ins
  for each row execute function private.guard_check_in();

-- ---------------------------------------------------------------------------
-- Door actives, picked per cycle
-- ---------------------------------------------------------------------------

create table public.door_actives (
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  member_id uuid not null references public.members (id) on delete cascade,
  added_by uuid references public.members (id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (cycle_id, member_id)
);

create index door_actives_member_idx on public.door_actives (member_id);

alter table public.door_actives enable row level security;
revoke all on table public.door_actives from anon, authenticated;
grant select on table public.door_actives to authenticated;
grant select, insert, update, delete on table public.door_actives to service_role;

create policy door_actives_select on public.door_actives
  for select to authenticated
  using (
    cycle_id in (select private.admin_cycle_ids())
    or (member_id = (select private.my_member_id()) and cycle_id = (select private.active_cycle_id()))
  );

create or replace function private.can_run_door()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_admin()
      or (private.is_member() and exists (
            select 1 from public.door_actives d
            where d.member_id = private.my_member_id() and d.cycle_id = private.active_cycle_id()));
$$;

-- For showing the Door tab. The functions below check again.
create or replace function public.can_run_door()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.can_run_door(), false);
$$;

create or replace function public.set_door_active(p_member_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle public.cycles;
begin
  perform private.require_admin();
  select * into v_cycle from public.cycles where id = private.active_cycle_id();
  if v_cycle.id is null then
    raise exception 'No active cycle' using errcode = 'P0002';
  end if;
  if not p_on then
    delete from public.door_actives where cycle_id = v_cycle.id and member_id = p_member_id;
    if not found then return; end if;
  else
    -- Test cycles use their own personas, real cycles use real members.
    if not exists (
      select 1 from public.members m
      where m.id = p_member_id and m.status = 'approved'
        and (select tp.cycle_id from public.test_personas tp where tp.user_id = m.user_id)
            is not distinct from (case when v_cycle.is_test then v_cycle.id end)
    ) then
      raise exception 'Only an approved active can work the door' using errcode = 'P0001';
    end if;
    insert into public.door_actives (cycle_id, member_id, added_by)
    values (v_cycle.id, p_member_id, private.my_member_id())
    on conflict do nothing;
    if not found then return; end if;
  end if;
  perform private.audit(case when p_on then 'door.add' else 'door.remove' end, 'members', p_member_id,
                        jsonb_build_object('cycle_id', v_cycle.id));
end;
$$;

-- ---------------------------------------------------------------------------
-- Who may attend. Reads releases only, never the pipeline, so a refusal cannot
-- reveal a cut that has not been released.
-- ---------------------------------------------------------------------------

create or replace function private.may_attend(p_rushee_id uuid, p_round int)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.rushee_releases r
    where r.rushee_id = p_rushee_id
      and r.released_round >= p_round
      and r.released_status not in ('not_moving_forward', 'final_decision')
  );
$$;

-- ---------------------------------------------------------------------------
-- Rushee side
-- ---------------------------------------------------------------------------

drop function public.check_in(text);

-- True if this made a new check-in. False if they were already checked in, which changes nothing.
-- The server uploads the selfie first, to {cycle_id}/{rushee_id}/checkin-{round}-{anything}.jpg.
create or replace function public.check_in(p_code text, p_photo_path text default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_rushee uuid := private.my_rushee_id();
  v_event public.events;
begin
  if v_rushee is null then
    raise exception 'Register first' using errcode = '42501';
  end if;
  v_event := private.event_for_code(p_code);
  if not private.may_attend(v_rushee, v_event.round_number) then
    raise exception 'Not on the list for this event' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.check_ins c where c.event_id = v_event.id and c.rushee_id = v_rushee) then
    return false;
  end if;

  if v_event.round_number <= 3 then
    if p_photo_path is null then
      raise exception 'Selfie required' using errcode = 'P0001';
    end if;
    if p_photo_path !~ ('^' || v_event.cycle_id || '/' || v_rushee || '/checkin-' || v_event.round_number || '-[a-z0-9]+\.jpg$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'photos' and o.name = p_photo_path) then
      raise exception 'Selfie required' using errcode = 'P0001';
    end if;
  end if;

  insert into public.check_ins (event_id, rushee_id, method, photo_path)
  values (v_event.id, v_rushee, 'self', case when v_event.round_number <= 3 then p_photo_path end)
  on conflict (event_id, rushee_id) do nothing;
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Door side
-- ---------------------------------------------------------------------------

-- Finds people by name at the door. It says who is already checked in and nothing
-- about who may attend: that is answered only by trying to check them in.
create or replace function public.door_search(p_event_id uuid, p_query text)
returns table (rushee_id uuid, full_name text, preferred_name text, year text, photo_path text, checked_in boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_query text := lower(regexp_replace(btrim(coalesce(p_query, '')), '\s+', ' ', 'g'));
begin
  if not private.can_run_door() then
    raise exception 'Door access required' using errcode = '42501';
  end if;
  if length(v_query) < 2 then return; end if;
  return query
    select r.id, p.full_name, p.preferred_name, r.year, r.registration_photo_path,
           exists (select 1 from public.check_ins c where c.event_id = p_event_id and c.rushee_id = r.id)
      from public.rushees r
      join public.profiles p on p.user_id = r.user_id
     where r.cycle_id = private.active_cycle_id()
       and (position(v_query in lower(coalesce(p.full_name, ''))) > 0
            or position(v_query in lower(coalesce(p.preferred_name, '') || ' ' || split_part(coalesce(p.full_name, ''), ' ', -1))) > 0)
     order by p.full_name, r.id
     limit 8;
end;
$$;

-- Checks someone in by name. Someone is looking at them, so no selfie.
create or replace function public.manual_check_in(p_event_id uuid, p_rushee_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  if not private.can_run_door() then
    raise exception 'Door access required' using errcode = '42501';
  end if;
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id() and checkin_open;
  if v_event.id is null then
    raise exception 'Check-in is not open' using errcode = 'P0001';
  end if;
  -- One message for every reason: not released, cut, another cycle or no such person.
  if not exists (select 1 from public.rushees r where r.id = p_rushee_id and r.cycle_id = v_event.cycle_id)
     or not private.may_attend(p_rushee_id, v_event.round_number) then
    raise exception 'Not on the list for this event' using errcode = 'P0001';
  end if;
  insert into public.check_ins (event_id, rushee_id, method, checked_in_by)
  values (v_event.id, p_rushee_id, 'manual', private.my_member_id())
  on conflict (event_id, rushee_id) do nothing;
  return found;
end;
$$;

-- Same as before, plus: Bid Interviews have no check-in.
create or replace function public.set_check_in_open(p_event_id uuid, p_open boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  perform private.require_admin();
  select e.* into v_event from public.events e
    join public.cycles c on c.id = e.cycle_id
   where e.id = p_event_id and c.status = 'active';
  if v_event.id is null then
    raise exception 'Event not found in an active cycle' using errcode = 'P0002';
  end if;
  if p_open and v_event.round_number >= 5 then
    raise exception 'Bid Interviews have no check-in' using errcode = 'P0001';
  end if;
  if p_open then
    update public.events set checkin_open = false
     where cycle_id = v_event.cycle_id and id <> p_event_id and checkin_open;
  end if;
  update public.events
     set checkin_open = p_open,
         checkin_code = case when p_open then coalesce(checkin_code, private.new_check_in_code()) else checkin_code end
   where id = p_event_id;
  perform private.audit(case when p_open then 'check_in.open' else 'check_in.close' end, 'events', p_event_id, '{}'::jsonb);
end;
$$;

-- Close it if it was opened before this rule.
update public.events set checkin_open = false where round_number >= 5 and checkin_open;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.check_in(text, text) from public, anon;
grant execute on function public.check_in(text, text) to authenticated;
revoke all on function public.can_run_door() from public, anon;
grant execute on function public.can_run_door() to authenticated;
revoke all on function public.set_door_active(uuid, boolean) from public, anon;
grant execute on function public.set_door_active(uuid, boolean) to authenticated;
revoke all on function public.door_search(uuid, text) from public, anon;
grant execute on function public.door_search(uuid, text) to authenticated;
revoke all on function public.manual_check_in(uuid, uuid) from public, anon;
grant execute on function public.manual_check_in(uuid, uuid) to authenticated;

revoke all on function private.guard_check_in() from public;
revoke all on function private.can_run_door() from public;
revoke all on function private.may_attend(uuid, int) from public;
