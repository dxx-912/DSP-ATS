-- Voting in Rounds 1 to 3.
--   * Admins open and close each round, once each. Closing is final, because everyone
--     can see the totals from then on.
--   * An active saves their whole ballot at once. The database checks the round is
--     open, the budget, and that each rushee can receive votes.
--   * Only rushees checked in to the event can receive votes, or those an admin made
--     an exception for (rushee_pipeline.votable_overrides).

-- ---------------------------------------------------------------------------
-- vote_ballots: one row per active per round, so saves can be retried safely
-- ---------------------------------------------------------------------------

-- revision goes up with every change. A save names the revision it was made from, so an
-- old request that arrives late is refused instead of undoing a newer one. save_id is
-- the last save that landed, so a repeated request is recognised and changes nothing.
create table public.vote_ballots (
  event_id uuid not null references public.events (id) on delete cascade,
  voter_member_id uuid not null references public.members (id) on delete cascade,
  revision int not null default 0,
  save_id uuid,
  -- True once they saved at least one vote. Undoing a check-in does not change it: a
  -- drop in "how many have voted" would show who had votes while the round is open.
  voted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (event_id, voter_member_id)
);

create index vote_ballots_voter_idx on public.vote_ballots (voter_member_id);

create trigger vote_ballots_updated_at
  before update on public.vote_ballots
  for each row execute function private.set_updated_at();

alter table public.vote_ballots enable row level security;
revoke all on table public.vote_ballots from anon, authenticated;
grant select on table public.vote_ballots to authenticated;
grant select, insert, update, delete on table public.vote_ballots to service_role;

-- Own ballot only, admins included.
create policy vote_ballots_select on public.vote_ballots
  for select to authenticated
  using (voter_member_id = (select private.my_member_id()));

-- ---------------------------------------------------------------------------
-- Who can receive votes
-- ---------------------------------------------------------------------------

create or replace function private.is_votable(p_event_id uuid, p_rushee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.events e
    join public.rushees r on r.cycle_id = e.cycle_id
    join public.rushee_pipeline p on p.rushee_id = r.id
    where e.id = p_event_id and r.id = p_rushee_id
      and (p.internal_status <> 'cut' or p.cut_after_round >= e.round_number)
      and (
        e.id = any (p.votable_overrides)
        or exists (select 1 from public.check_ins c where c.event_id = e.id and c.rushee_id = r.id)
      )
  );
$$;

-- The caller's ballot as it is stored right now.
create or replace function private.my_ballot(p_event_id uuid, p_status text)
returns jsonb
language sql
volatile
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'status', p_status,
    'revision', coalesce((select b.revision from public.vote_ballots b
                           where b.event_id = p_event_id and b.voter_member_id = private.my_member_id()), 0),
    'save_id', (select b.save_id from public.vote_ballots b
                 where b.event_id = p_event_id and b.voter_member_id = private.my_member_id()),
    'votes', coalesce((select jsonb_object_agg(v.rushee_id, v.count) from public.votes v
                        where v.event_id = p_event_id and v.voter_member_id = private.my_member_id()), '{}'::jsonb)
  );
$$;

-- Replaces the caller's whole ballot for one round. p_votes is [{"rushee_id", "count"}].
-- Returns {status, revision, save_id, votes} with what is stored afterwards. Status:
--   saved   this save is stored (now, or already when it was sent before)
--   stale   the ballot changed since p_revision, nothing was stored
--   closed  the round is not open, nothing was stored
-- p_voter is who the phone thinks is voting. A retry that was waiting while someone else
-- signed in on the same phone is refused, not saved as theirs.
create or replace function public.cast_votes(p_event_id uuid, p_voter uuid, p_votes jsonb, p_revision int, p_save_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id();
  v_event public.events;
  v_ballot public.vote_ballots;
  v_total bigint;
begin
  if v_member is null then
    raise exception 'Approved actives only' using errcode = '42501';
  end if;
  if p_voter is distinct from v_member then
    raise exception 'Signed in as someone else' using errcode = '42501';
  end if;
  if p_save_id is null or p_revision is null or jsonb_typeof(p_votes) is distinct from 'array' then
    raise exception 'Invalid votes' using errcode = '22023';
  end if;
  -- Shared, so everyone can vote at once. Closing the round waits for votes already
  -- being saved, and any that come after see it closed.
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id()
     for share;
  if v_event.id is null or not v_event.voting_enabled then
    raise exception 'No voting for this event' using errcode = 'P0002';
  end if;

  select * into v_ballot from public.vote_ballots
   where event_id = p_event_id and voter_member_id = v_member for update;
  -- Sent before and it landed. Checked first, so a vote that counted is never reported
  -- as lost, even if the round has closed since.
  if v_ballot.save_id = p_save_id then
    return private.my_ballot(p_event_id, 'saved');
  end if;
  if v_event.voting_state <> 'open' then
    return private.my_ballot(p_event_id, 'closed');
  end if;
  if v_ballot.event_id is null then
    insert into public.vote_ballots (event_id, voter_member_id) values (p_event_id, v_member)
    on conflict do nothing;
    select * into v_ballot from public.vote_ballots
     where event_id = p_event_id and voter_member_id = v_member for update;
  end if;
  if v_ballot.save_id = p_save_id then
    return private.my_ballot(p_event_id, 'saved');
  end if;
  if v_ballot.revision <> p_revision then
    return private.my_ballot(p_event_id, 'stale');
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int)
    where x.rushee_id is null or x.count is null or x.count < 1
  ) or (
    select count(*) <> count(distinct x.rushee_id) from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int)
  ) then
    raise exception 'Invalid votes' using errcode = '22023';
  end if;
  select coalesce(sum(x.count), 0) into v_total from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int);
  if v_total > v_event.vote_budget then
    raise exception 'Over the vote budget' using errcode = 'P0001';
  end if;
  if exists (
    select 1 from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int)
    where not private.is_votable(p_event_id, x.rushee_id)
  ) then
    raise exception 'Not checked in to this event' using errcode = 'P0001';
  end if;

  delete from public.votes v
   where v.event_id = p_event_id and v.voter_member_id = v_member
     and v.rushee_id not in (select x.rushee_id from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int));
  insert into public.votes (event_id, voter_member_id, rushee_id, count)
  select p_event_id, v_member, x.rushee_id, x.count
    from jsonb_to_recordset(p_votes) as x(rushee_id uuid, count int)
  on conflict (event_id, voter_member_id, rushee_id) do update set count = excluded.count;

  update public.vote_ballots
     set revision = revision + 1, save_id = p_save_id, voted = v_total > 0
   where event_id = p_event_id and voter_member_id = v_member;
  return private.my_ballot(p_event_id, 'saved');
end;
$$;

-- ---------------------------------------------------------------------------
-- Admin side
-- ---------------------------------------------------------------------------

create or replace function public.open_voting(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_other text;
begin
  perform private.require_admin();
  -- The cycle row first, so two admins cannot open two rounds at the same moment.
  perform 1 from public.cycles where id = private.active_cycle_id() for no key update;
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id() for no key update;
  if v_event.id is null or not v_event.voting_enabled then
    raise exception 'No voting for this event' using errcode = 'P0002';
  end if;
  if v_event.voting_state = 'open' then return; end if;
  if v_event.voting_state = 'closed' then
    raise exception 'Voting has closed for this round' using errcode = 'P0001';
  end if;
  select e.name into v_other from public.events e
   where e.cycle_id = v_event.cycle_id and e.voting_state = 'open' limit 1;
  if v_other is not null then
    raise exception 'Voting is still open for %', v_other using errcode = 'P0001';
  end if;
  update public.events set voting_state = 'open' where id = p_event_id;
  perform private.audit('voting.open', 'events', p_event_id, jsonb_build_object('round_number', v_event.round_number));
end;
$$;

create or replace function public.close_voting(p_event_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  perform private.require_admin();
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id() for no key update;
  if v_event.id is null then
    raise exception 'No voting for this event' using errcode = 'P0002';
  end if;
  if v_event.voting_state = 'closed' then return; end if;
  if v_event.voting_state <> 'open' then
    raise exception 'Voting is not open' using errcode = 'P0001';
  end if;
  update public.events set voting_state = 'closed' where id = p_event_id;
  perform private.audit('voting.close', 'events', p_event_id, jsonb_build_object('round_number', v_event.round_number));
end;
$$;

-- Takes away one rushee's votes in a round and gives them back to the voters. Their
-- ballots move on a revision, so a phone still showing the old ballot finds out.
create or replace function private.return_votes(p_event_id uuid, p_rushee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voters uuid[];
begin
  with gone as (
    delete from public.votes where event_id = p_event_id and rushee_id = p_rushee_id returning voter_member_id
  )
  select array_agg(voter_member_id) into v_voters from gone;
  insert into public.vote_ballots (event_id, voter_member_id, revision, voted)
  select p_event_id, u, 1, true from unnest(v_voters) u
  on conflict (event_id, voter_member_id)
    do update set revision = vote_ballots.revision + 1, save_id = null;
end;
$$;

-- Lets a rushee receive votes without checking in, or stops it.
create or replace function public.set_vote_exception(p_event_id uuid, p_rushee_id uuid, p_on boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_pipeline public.rushee_pipeline;
begin
  perform private.require_admin();
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id() for no key update;
  if v_event.id is null or not v_event.voting_enabled then
    raise exception 'No voting for this event' using errcode = 'P0002';
  end if;
  if v_event.voting_state = 'closed' then
    raise exception 'Voting has closed for this round' using errcode = 'P0001';
  end if;
  select p.* into v_pipeline from public.rushee_pipeline p
    join public.rushees r on r.id = p.rushee_id
   where p.rushee_id = p_rushee_id and r.cycle_id = v_event.cycle_id for update of p;
  if v_pipeline.rushee_id is null
     or (p_on and v_pipeline.internal_status = 'cut' and v_pipeline.cut_after_round < v_event.round_number) then
    raise exception 'Not in this round' using errcode = 'P0001';
  end if;
  if p_on = (p_event_id = any (v_pipeline.votable_overrides)) then return; end if;

  update public.rushee_pipeline
     set votable_overrides = case when p_on then array_append(votable_overrides, p_event_id)
                                  else array_remove(votable_overrides, p_event_id) end
   where rushee_id = p_rushee_id;
  if not private.is_votable(p_event_id, p_rushee_id) then
    perform private.return_votes(p_event_id, p_rushee_id);
  end if;
  perform private.audit(case when p_on then 'vote_exception.add' else 'vote_exception.remove' end, 'rushees', p_rushee_id,
                        jsonb_build_object('event_id', p_event_id));
end;
$$;

-- Same as before, plus: ballots that lose votes move on a revision, and someone with an
-- exception still loses the votes, as the admin is told.
create or replace function public.undo_check_in(p_event_id uuid, p_rushee_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_check_in public.check_ins;
begin
  perform private.require_admin();
  -- Locks the round, so a vote for them cannot land halfway through.
  select * into v_event from public.events
   where id = p_event_id and cycle_id = private.active_cycle_id()
     for no key update;
  if v_event.id is null then
    raise exception 'Event not found in the active cycle' using errcode = 'P0002';
  end if;
  if v_event.voting_state = 'closed' then
    raise exception 'Voting has closed for this round' using errcode = 'P0001';
  end if;

  delete from public.check_ins
   where event_id = p_event_id and rushee_id = p_rushee_id
  returning * into v_check_in;
  if v_check_in.id is null then
    return null; -- already undone
  end if;
  perform private.return_votes(p_event_id, p_rushee_id);

  perform private.audit('check_in.undo', 'rushees', p_rushee_id,
    jsonb_build_object('event_id', p_event_id, 'method', v_check_in.method, 'checked_in_at', v_check_in.created_at));
  return v_check_in.photo_path;
end;
$$;

-- Counts approved members of the event's own world who have voted.
create or replace function public.event_participation(p_event_id uuid)
returns table (voters int, members int)
language sql
stable
security definer
set search_path = ''
as $$
  with e as (
    select ev.id, case when c.is_test then c.id end as test_cycle_id
    from public.events ev
    join public.cycles c on c.id = ev.cycle_id
    where ev.id = p_event_id
      and (
        ev.cycle_id in (select private.admin_cycle_ids())
        or (private.is_member() and ev.voting_state = 'closed' and ev.cycle_id = private.active_cycle_id())
      )
  ), m as (
    select mem.id from public.members mem, e
    where mem.status = 'approved'
      and (select tp.cycle_id from public.test_personas tp where tp.user_id = mem.user_id) is not distinct from e.test_cycle_id
  )
  select
    (select count(*)::int from m where m.id in (
      select v.voter_member_id from public.votes v where v.event_id = e.id
      union
      select b.voter_member_id from public.vote_ballots b where b.event_id = e.id and b.voted
    )),
    (select count(*)::int from m)
  from e;
$$;

-- Same as before, plus: whether a round has voting is also fixed once voting has opened.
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

  if (new.vote_budget <> old.vote_budget or new.voting_enabled <> old.voting_enabled) and v_opened then
    raise exception 'Voting has opened for this round' using errcode = 'P0001';
  end if;
  if old.round_number = 3 and old.starts_at is not null and new.starts_at is null
     and v_cycle.status = 'active' and not v_cycle.is_test then
    raise exception 'Round 3 needs a start time' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.cast_votes(uuid, uuid, jsonb, int, uuid) from public, anon;
grant execute on function public.cast_votes(uuid, uuid, jsonb, int, uuid) to authenticated;
revoke all on function public.open_voting(uuid) from public, anon;
grant execute on function public.open_voting(uuid) to authenticated;
revoke all on function public.close_voting(uuid) from public, anon;
grant execute on function public.close_voting(uuid) to authenticated;
revoke all on function public.set_vote_exception(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_vote_exception(uuid, uuid, boolean) to authenticated;

revoke all on function private.is_votable(uuid, uuid) from public;
revoke all on function private.my_ballot(uuid, text) from public;
revoke all on function private.return_votes(uuid, uuid) from public;
