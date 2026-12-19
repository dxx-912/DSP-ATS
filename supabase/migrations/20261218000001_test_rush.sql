-- Test rush: a whole rush cycle played by bots on a test cycle, with one seat for a person.
--
--   * A run lives on its own test cycle. The runner (pnpm test-rush, local Supabase only)
--     creates the cycle, signs every bot in as its own persona and plays the stages.
--   * test_runs holds the run's settings, where it is, and the commands a person sends
--     from the control bar: pause, resume, next, stop and switching seats.
--   * test_run_screens is what the person saw in the app during the run, so the checks can
--     prove their screens only showed what their role may see.
--   * Real admins start runs and send commands. The person in the seat persona can read
--     their own run's status. Nobody else reads either table.

create table public.test_runs (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid unique references public.cycles (id) on delete cascade,
  status text not null default 'requested'
    check (status in ('requested', 'starting', 'running', 'checking', 'passed', 'failed', 'stopped', 'error')),
  -- Whose seat the person holds. empty_seat: nobody is in it, the run treats it as a no show.
  seat text not null check (seat in ('admin', 'active', 'rushee')),
  empty_seat boolean not null default false,
  -- For the rushee seat: bid track, cut at Cut 1, cut at Cut 2, or let the votes decide.
  path text not null default 'votes' check (path in ('bid', 'cut1', 'cut2', 'votes')),
  pace text not null check (pace in ('real', 'fast', 'step')),
  seed int not null check (seed between 1 and 999999),
  rushees int not null check (rushees between 20 and 300),
  actives int not null check (actives between 10 and 79),
  -- Where the run is, for the control bar. Written by the runner.
  stage text,
  step text,
  happening text,
  todo text,
  deadline timestamptz,
  bots_acted int not null default 0,
  bots_total int not null default 0,
  waiting_for_next boolean not null default false,
  -- Commands.
  paused boolean not null default false,
  next_count int not null default 0,
  stop_requested boolean not null default false,
  heartbeat_at timestamptz,
  result_summary text,
  requested_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  finished_at timestamptz
);

-- One run at a time.
create unique index test_runs_one_live on public.test_runs ((true))
  where status in ('requested', 'starting', 'running', 'checking');

create trigger test_runs_updated_at
  before update on public.test_runs
  for each row execute function private.set_updated_at();

create table public.test_run_screens (
  id bigint generated always as identity primary key,
  run_id uuid not null references public.test_runs (id) on delete cascade,
  view text not null check (view in ('admin', 'active', 'rushee', 'other')),
  user_id uuid not null,
  path text not null check (char_length(path) <= 300),
  body text not null check (char_length(body) <= 40000),
  created_at timestamptz not null default now()
);

create index test_run_screens_run_idx on public.test_run_screens (run_id, id);

-- The runner process says it is alive, and where its app is.
create table private.test_rush_runner (
  id int primary key default 1 check (id = 1),
  app_url text not null,
  heartbeat_at timestamptz not null default now()
);
alter table private.test_rush_runner enable row level security;

alter table public.test_runs enable row level security;
alter table public.test_run_screens enable row level security;
revoke all on table public.test_runs, public.test_run_screens from anon, authenticated;
grant select on table public.test_runs, public.test_run_screens to authenticated;
grant select, insert, update, delete on table public.test_runs, public.test_run_screens to service_role;

create policy test_runs_select on public.test_runs
  for select to authenticated
  using ((select private.is_admin()));

create policy test_run_screens_select on public.test_run_screens
  for select to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- The run the caller is part of: the seat persona of a live run, or a real admin whose
-- admin view is on a run's cycle. Bots and other personas get nothing.
create or replace function private.my_test_run_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select r.id
  from public.test_runs r
  where r.cycle_id is not null
    and (
      exists (
        select 1 from public.test_personas tp
        where tp.user_id = auth.uid() and tp.cycle_id = r.cycle_id
          and tp.persona_key = 'you-' || r.seat
      )
      or (
        private.is_admin() and not private.is_test_persona()
        and exists (select 1 from private.admin_test_focus f where f.user_id = auth.uid() and f.cycle_id = r.cycle_id)
      )
    )
  order by r.created_at desc
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Functions
-- ---------------------------------------------------------------------------

create or replace function public.request_test_run(
  p_seat text, p_path text, p_pace text, p_seed int, p_rushees int, p_actives int, p_empty_seat boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform private.require_real_admin();
  if exists (select 1 from public.test_runs where status in ('requested', 'starting', 'running', 'checking')) then
    raise exception 'A test rush is already running' using errcode = 'P0001';
  end if;
  insert into public.test_runs (seat, path, pace, seed, rushees, actives, empty_seat, requested_by, happening)
  values (p_seat, coalesce(p_path, 'votes'), p_pace, p_seed, p_rushees, p_actives, coalesce(p_empty_seat, false), auth.uid(),
          'Waiting for the runner to pick this up.')
  returning id into v_id;
  perform private.audit('test_run.request', 'test_runs', v_id, jsonb_build_object(
    'seat', p_seat, 'path', p_path, 'pace', p_pace, 'seed', p_seed, 'rushees', p_rushees, 'actives', p_actives, 'empty_seat', p_empty_seat));
  return v_id;
end;
$$;

-- pause, resume, next, stop, or seat (with p_seat).
create or replace function public.test_run_command(p_run_id uuid, p_command text, p_seat text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_real_admin();
  if p_command not in ('pause', 'resume', 'next', 'stop', 'seat') then
    raise exception 'Unknown command' using errcode = '22023';
  end if;
  if p_command = 'seat' and (p_seat is null or p_seat not in ('admin', 'active', 'rushee')) then
    raise exception 'Unknown seat' using errcode = '22023';
  end if;
  update public.test_runs
     set paused = case p_command when 'pause' then true when 'resume' then false when 'next' then false else paused end,
         next_count = next_count + case when p_command = 'next' then 1 else 0 end,
         stop_requested = stop_requested or p_command = 'stop',
         seat = case when p_command = 'seat' then p_seat else seat end,
         empty_seat = case when p_command = 'seat' then false else empty_seat end
   where id = p_run_id and status in ('requested', 'starting', 'running');
  if not found then
    raise exception 'That run has finished' using errcode = 'P0002';
  end if;
  perform private.audit('test_run.' || p_command, 'test_runs', p_run_id, jsonb_build_object('seat', p_seat));
end;
$$;

-- For the control bar: where the run is. Only for the person in it (see my_test_run_id).
create or replace function public.my_test_run()
returns table (
  id uuid, cycle_id uuid, status text, seat text, path text, pace text, stage text, step text, happening text,
  todo text, deadline timestamptz, bots_acted int, bots_total int, waiting_for_next boolean, paused boolean,
  result_summary text, heartbeat_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.cycle_id, r.status, r.seat, r.path, r.pace, r.stage, r.step, r.happening,
         r.todo, r.deadline, r.bots_acted, r.bots_total, r.waiting_for_next, r.paused,
         r.result_summary, r.heartbeat_at
  from public.test_runs r
  where r.id = private.my_test_run_id();
$$;

-- What the person in the run saw on one screen. The view is worked out here, not sent.
create or replace function public.record_test_screen(p_path text, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_run uuid := private.my_test_run_id();
  v_view text;
begin
  if v_run is null then return; end if;
  if not exists (select 1 from public.test_runs where id = v_run and status in ('starting', 'running')) then return; end if;
  select case
           when tp.kind = 'rushee' then 'rushee'
           when tp.kind = 'active' then 'active'
           when tp.user_id is null and private.is_admin() then 'admin'
           else 'other'
         end
    into v_view
    from (select 1) one
    left join public.test_personas tp on tp.user_id = auth.uid();
  insert into public.test_run_screens (run_id, view, user_id, path, body)
  values (v_run, v_view, auth.uid(), left(coalesce(p_path, ''), 300), left(coalesce(p_body, ''), 40000));
end;
$$;

-- The runner, with the service role.
create or replace function public.test_rush_heartbeat(p_app_url text)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.test_rush_runner (id, app_url, heartbeat_at) values (1, p_app_url, now())
  on conflict (id) do update set app_url = excluded.app_url, heartbeat_at = excluded.heartbeat_at;
$$;

-- For the Testing screen: is a runner listening, and where is its app.
create or replace function public.test_rush_runner()
returns table (app_url text, heartbeat_at timestamptz, listening boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_real_admin();
  return query select r.app_url, r.heartbeat_at, r.heartbeat_at > now() - interval '15 seconds' from private.test_rush_runner r;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.request_test_run(text, text, text, int, int, int, boolean) from public, anon;
grant execute on function public.request_test_run(text, text, text, int, int, int, boolean) to authenticated;
revoke all on function public.test_run_command(uuid, text, text) from public, anon;
grant execute on function public.test_run_command(uuid, text, text) to authenticated;
revoke all on function public.my_test_run() from public, anon;
grant execute on function public.my_test_run() to authenticated;
revoke all on function public.record_test_screen(text, text) from public, anon;
grant execute on function public.record_test_screen(text, text) to authenticated;
revoke all on function public.test_rush_heartbeat(text) from public, anon, authenticated;
grant execute on function public.test_rush_heartbeat(text) to service_role;
revoke all on function public.test_rush_runner() from public, anon;
grant execute on function public.test_rush_runner() to authenticated;

revoke all on function private.my_test_run_id() from public;
