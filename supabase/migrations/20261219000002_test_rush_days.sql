-- Test rush, day by day. A run in "days" mode plays one day of rush at a time:
--
--   * Each day the person picks one seat (admin, active or rushee) with the view switch.
--     The seat locks for that day: the view switch cannot change it until Next day.
--   * Run today plays the day's event with the bots. Next day moves the cycle's clock to
--     9 AM the next day, closes anything still open and unlocks the seat.
--   * The runner (service role) writes where the run is. The person sends commands
--     through test_run_command, which checks the caller is a real admin.

alter table public.test_runs
  add column mode text not null default 'whole' check (mode in ('whole', 'days')),
  -- The seat picked for today, or null when it is unlocked and waiting for a pick.
  add column day_seat text check (day_seat in ('admin', 'active', 'rushee')),
  -- pick: no seat yet. ready: seat locked, Run today not pressed. running: the day is
  -- being played. done: today is played. moving: going to the next day.
  add column day_state text check (day_state in ('pick', 'ready', 'running', 'done', 'moving')),
  add column day_index int not null default 0,
  add column days_total int not null default 0,
  add column day_label text,
  -- The part of the day being played: before, during, after, or the cut before them.
  add column day_part text,
  add column cut_due text,
  add column run_today_count int not null default 0,
  add column next_day_count int not null default 0,
  -- One entry per day: date, label, seat, played. Written by the runner, for the report.
  add column days jsonb not null default '[]'::jsonb;

-- ---------------------------------------------------------------------------
-- Starting a run: the mode is new
-- ---------------------------------------------------------------------------

drop function public.request_test_run(text, text, text, int, int, int, boolean);

create or replace function public.request_test_run(
  p_seat text, p_path text, p_pace text, p_seed int, p_rushees int, p_actives int, p_empty_seat boolean default false,
  p_mode text default 'whole'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_mode text := coalesce(p_mode, 'whole');
begin
  perform private.require_real_admin();
  if v_mode not in ('whole', 'days') then
    raise exception 'Unknown mode' using errcode = '22023';
  end if;
  if exists (select 1 from public.test_runs where status in ('requested', 'starting', 'running', 'checking')) then
    raise exception 'A test rush is already running' using errcode = 'P0001';
  end if;
  insert into public.test_runs (seat, path, pace, seed, rushees, actives, empty_seat, requested_by, happening, mode, day_state)
  values (p_seat, coalesce(p_path, 'votes'), p_pace, p_seed, p_rushees, p_actives,
          case when v_mode = 'days' then false else coalesce(p_empty_seat, false) end, auth.uid(),
          'Waiting for the runner to pick this up.', v_mode, case when v_mode = 'days' then 'pick' end)
  returning id into v_id;
  perform private.audit('test_run.request', 'test_runs', v_id, jsonb_build_object(
    'seat', p_seat, 'path', p_path, 'pace', p_pace, 'seed', p_seed, 'rushees', p_rushees, 'actives', p_actives,
    'empty_seat', p_empty_seat, 'mode', v_mode));
  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Commands: pause, resume, next, stop, seat (with p_seat), run_today, next_day
-- ---------------------------------------------------------------------------

create or replace function public.test_run_command(p_run_id uuid, p_command text, p_seat text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run public.test_runs;
begin
  perform private.require_real_admin();
  if p_command not in ('pause', 'resume', 'next', 'stop', 'seat', 'run_today', 'next_day') then
    raise exception 'Unknown command' using errcode = '22023';
  end if;
  if p_command = 'seat' and (p_seat is null or p_seat not in ('admin', 'active', 'rushee')) then
    raise exception 'Unknown seat' using errcode = '22023';
  end if;
  select * into v_run from public.test_runs
   where id = p_run_id and status in ('requested', 'starting', 'running')
     for update;
  if v_run.id is null then
    raise exception 'That run has finished' using errcode = 'P0002';
  end if;

  if v_run.mode = 'days' then
    if p_command = 'seat' then
      if v_run.day_state = 'moving' then
        raise exception 'Wait for the next day to start' using errcode = 'P0001';
      end if;
      if v_run.day_seat is not null and v_run.day_seat <> p_seat then
        raise exception 'Your seat is locked for today' using errcode = 'P0001';
      end if;
      update public.test_runs
         set seat = p_seat, day_seat = p_seat, empty_seat = false,
             day_state = case when day_state = 'pick' then 'ready' else day_state end
       where id = v_run.id;
    elsif p_command = 'run_today' then
      if v_run.day_seat is null then
        raise exception 'Pick your seat for today first' using errcode = 'P0001';
      end if;
      if v_run.day_state = 'running' then
        raise exception 'Today is already running' using errcode = 'P0001';
      end if;
      if v_run.day_state = 'moving' then
        raise exception 'Wait for the next day to start' using errcode = 'P0001';
      end if;
      -- Pressed again on a day already played: the runner checks that nothing new happens.
      update public.test_runs set run_today_count = run_today_count + 1 where id = v_run.id;
    elsif p_command = 'next_day' then
      if v_run.day_state = 'moving' then
        raise exception 'Already moving to the next day' using errcode = 'P0001';
      end if;
      if v_run.days_total > 0 and v_run.day_index >= v_run.days_total - 1 then
        raise exception 'Bid Interviews are the last day for now' using errcode = 'P0001';
      end if;
      update public.test_runs set next_day_count = next_day_count + 1, day_state = 'moving' where id = v_run.id;
    elsif p_command in ('pause', 'resume', 'next', 'stop') then
      update public.test_runs
         set paused = case p_command when 'pause' then true when 'resume' then false when 'next' then false else paused end,
             next_count = next_count + case when p_command = 'next' then 1 else 0 end,
             stop_requested = stop_requested or p_command = 'stop'
       where id = v_run.id;
    end if;
  else
    if p_command in ('run_today', 'next_day') then
      raise exception 'Only day by day runs have days' using errcode = '22023';
    end if;
    update public.test_runs
       set paused = case p_command when 'pause' then true when 'resume' then false when 'next' then false else paused end,
           next_count = next_count + case when p_command = 'next' then 1 else 0 end,
           stop_requested = stop_requested or p_command = 'stop',
           seat = case when p_command = 'seat' then p_seat else seat end,
           empty_seat = case when p_command = 'seat' then false else empty_seat end
     where id = v_run.id;
  end if;
  perform private.audit('test_run.' || p_command, 'test_runs', p_run_id, jsonb_build_object('seat', p_seat));
end;
$$;

-- ---------------------------------------------------------------------------
-- The control bar: the day fields are new
-- ---------------------------------------------------------------------------

drop function public.my_test_run();

create or replace function public.my_test_run()
returns table (
  id uuid, cycle_id uuid, status text, seat text, path text, pace text, stage text, step text, happening text,
  todo text, deadline timestamptz, bots_acted int, bots_total int, waiting_for_next boolean, paused boolean,
  result_summary text, heartbeat_at timestamptz,
  mode text, day_seat text, day_state text, day_index int, days_total int, day_label text, day_part text, cut_due text
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.cycle_id, r.status, r.seat, r.path, r.pace, r.stage, r.step, r.happening,
         r.todo, r.deadline, r.bots_acted, r.bots_total, r.waiting_for_next, r.paused,
         r.result_summary, r.heartbeat_at,
         r.mode, r.day_seat, r.day_state, r.day_index, r.days_total, r.day_label, r.day_part, r.cut_due
  from public.test_runs r
  where r.id = private.my_test_run_id();
$$;

revoke all on function public.request_test_run(text, text, text, int, int, int, boolean, text) from public, anon;
grant execute on function public.request_test_run(text, text, text, int, int, int, boolean, text) to authenticated;
revoke all on function public.test_run_command(uuid, text, text) from public, anon;
grant execute on function public.test_run_command(uuid, text, text) to authenticated;
revoke all on function public.my_test_run() from public, anon;
grant execute on function public.my_test_run() to authenticated;
