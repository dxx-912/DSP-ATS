-- Check-in. Rushees register before rush, with their details and photo. At each
-- event they sign in, enter the code shown at the door and are checked in.
--
--   * A code works only while an admin has check-in open for that event.
--   * A rushee can check in only to a round they have been released into. The check
--     uses rushee_releases, never the pipeline, so a refused check-in cannot reveal
--     a decision that has not been released.
--   * Only admins open check-in, see the code or change it. Changes are audited.

-- ---------------------------------------------------------------------------
-- Clock. Test cycles run on fixed dates, so they carry their own "now".
-- ---------------------------------------------------------------------------

create or replace function private.cycle_now(p_cycle_id uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select (c.test_config ->> 'now')::timestamptz from public.cycles c where c.id = p_cycle_id and c.is_test),
    now()
  );
$$;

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
      and e.starts_at is not null and e.starts_at <= private.cycle_now(p_cycle_id)
  );
$$;

-- ---------------------------------------------------------------------------
-- Closing a cycle also closes check-in
-- ---------------------------------------------------------------------------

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
  update public.events set checkin_open = false where cycle_id = v_row.id and checkin_open;
  perform private.audit('cycle.close', 'cycles', v_row.id, '{}'::jsonb);
  return v_row;
end;
$$;

-- ---------------------------------------------------------------------------
-- Rushee side
-- ---------------------------------------------------------------------------

-- The event a code opens right now in the caller's cycle, or an error.
create or replace function private.event_for_code(p_code text)
returns public.events
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  select * into v_event from public.events
   where cycle_id = private.active_cycle_id()
     and checkin_open
     and checkin_code = upper(btrim(p_code));
  if v_event.id is null then
    raise exception 'Wrong or expired code' using errcode = 'P0001';
  end if;
  return v_event;
end;
$$;

-- Checking in twice is fine and changes nothing.
create or replace function public.check_in(p_code text)
returns uuid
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
  if not exists (
    select 1 from public.rushee_releases r
    where r.rushee_id = v_rushee
      and r.released_round >= v_event.round_number
      and r.released_status not in ('not_moving_forward', 'final_decision')
  ) then
    raise exception 'Not on the list for this event' using errcode = 'P0001';
  end if;
  insert into public.check_ins (event_id, rushee_id, method) values (v_event.id, v_rushee, 'self')
  on conflict (event_id, rushee_id) do nothing;
  return v_event.id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin side
-- ---------------------------------------------------------------------------

-- Six characters, without 0, O, 1 and I.
create or replace function private.new_check_in_code()
returns text
language sql
volatile
set search_path = ''
as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', (get_byte(b.bytes, i) & 31) + 1, 1), '')
  from (select uuid_send(gen_random_uuid()) as bytes) b, generate_series(0, 5) i;
$$;

-- One event at a time: opening one closes the others in its cycle.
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

create or replace function public.rotate_check_in_code(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  update public.events set checkin_code = private.new_check_in_code()
   where id = p_event_id and checkin_open;
  if not found then
    raise exception 'Check-in is not open' using errcode = 'P0002';
  end if;
  perform private.audit('check_in.rotate_code', 'events', p_event_id, '{}'::jsonb);
end;
$$;

-- The code, for the admin's QR screen. Null unless check-in is open.
create or replace function public.get_check_in_code(p_event_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return (select checkin_code from public.events where id = p_event_id and checkin_open);
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.check_in(text) from public, anon;
grant execute on function public.check_in(text) to authenticated;
revoke all on function public.set_check_in_open(uuid, boolean) from public, anon;
grant execute on function public.set_check_in_open(uuid, boolean) to authenticated;
revoke all on function public.rotate_check_in_code(uuid) from public, anon;
grant execute on function public.rotate_check_in_code(uuid) to authenticated;
revoke all on function public.get_check_in_code(uuid) from public, anon;
grant execute on function public.get_check_in_code(uuid) to authenticated;

revoke all on function private.cycle_now(uuid) from public;
revoke all on function private.event_for_code(text) from public;
revoke all on function private.new_check_in_code() from public;
