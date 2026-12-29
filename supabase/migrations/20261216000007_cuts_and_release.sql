-- Cuts and releases, always two separate steps.
--   * make_cut changes internal status only: rushee_pipeline and cut_decisions, which
--     rushees cannot read. It touches nothing a rushee can.
--   * release_cut publishes to rushee_releases and queues one email per person, in one
--     transaction. Emails are sent afterwards by the server, so a failed email never
--     undoes a release.

-- Cut 1 follows Round 2 and ranks on Rounds 1 plus 2. Cut 2 follows Round 3 and ranks on Round 3.
create table public.cuts (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  cut_number int not null check (cut_number in (1, 2)),
  -- Goes up each time the cut is changed, so nobody releases a cut they have not reviewed.
  revision int not null default 1,
  made_by uuid references public.members (id) on delete set null,
  made_at timestamptz not null default now(),
  released_by uuid references public.members (id) on delete set null,
  released_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cycle_id, cut_number)
);

create trigger cuts_updated_at
  before update on public.cuts
  for each row execute function private.set_updated_at();

create table public.cut_decisions (
  cut_id uuid not null references public.cuts (id) on delete cascade,
  rushee_id uuid not null references public.rushees (id) on delete cascade,
  advance boolean not null,
  -- True if an admin chose this one by hand, for example to settle a tie.
  by_hand boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (cut_id, rushee_id)
);

create index cut_decisions_rushee_idx on public.cut_decisions (rushee_id);

-- One "Application update" per person per release. Holds no result: who got which is
-- only in cut_decisions.
create type public.email_status as enum ('queued', 'sending', 'sent', 'failed', 'skipped');

create table public.email_log (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  cut_id uuid not null references public.cuts (id) on delete cascade,
  rushee_id uuid not null references public.rushees (id) on delete cascade,
  to_email text not null,
  status public.email_status not null default 'queued',
  attempts int not null default 0,
  -- Sent to the mail provider so a repeated request is not delivered twice. It lasts 24
  -- hours there. Replaced only when the provider said for certain it did not send.
  send_key uuid not null default gen_random_uuid(),
  -- When send_key was first used, if the answer to it is still unknown.
  unsure_since timestamptz,
  claimed_at timestamptz,
  sent_at timestamptz,
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (cut_id, rushee_id)
);

create index email_log_status_idx on public.email_log (cut_id, status);

create trigger email_log_updated_at
  before update on public.email_log
  for each row execute function private.set_updated_at();

alter table public.cuts enable row level security;
alter table public.cut_decisions enable row level security;
alter table public.email_log enable row level security;
revoke all on table public.cuts, public.cut_decisions, public.email_log from anon, authenticated;
grant select on table public.cuts, public.cut_decisions, public.email_log to authenticated;
grant select, insert, update, delete on table public.cuts, public.cut_decisions, public.email_log to service_role;

create policy cuts_select on public.cuts
  for select to authenticated
  using (cycle_id in (select private.admin_cycle_ids()));

create policy cut_decisions_select on public.cut_decisions
  for select to authenticated
  using (cut_id in (select c.id from public.cuts c where c.cycle_id in (select private.admin_cycle_ids())));

create policy email_log_select on public.email_log
  for select to authenticated
  using (cycle_id in (select private.admin_cycle_ids()));

-- ---------------------------------------------------------------------------
-- Ranking
-- ---------------------------------------------------------------------------

-- Who this cut decides on: everyone still in, plus those this same cut took out, so it
-- can be changed until it is released.
create or replace function private.cut_pool(p_cycle_id uuid, p_cut int)
returns table (rushee_id uuid, score int)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id,
    (select coalesce(sum(v.count), 0)::int from public.votes v
       join public.events e on e.id = v.event_id
      where v.rushee_id = r.id and e.cycle_id = p_cycle_id
        and e.round_number = any (case p_cut when 1 then array[1, 2] else array[3] end))
  from public.rushees r
  join public.rushee_pipeline p on p.rushee_id = r.id
  where r.cycle_id = p_cycle_id
    and (p.internal_status = 'active' or (p.internal_status = 'cut' and p.cut_after_round = p_cut + 1));
$$;

-- Null when the cut can be made, else why not.
create or replace function private.cut_blocker(p_cycle_id uuid, p_cut int)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_name text;
begin
  if p_cut is null or p_cut not in (1, 2) then return 'No such cut'; end if;
  if exists (select 1 from public.cuts where cycle_id = p_cycle_id and cut_number = p_cut and released_at is not null) then
    return 'This cut has been released';
  end if;
  if p_cut = 2 and not exists (select 1 from public.cuts where cycle_id = p_cycle_id and cut_number = 1 and released_at is not null) then
    return 'Release Cut 1 first';
  end if;
  select e.name into v_name from public.events e
   where e.cycle_id = p_cycle_id and e.voting_enabled and e.voting_state <> 'closed'
     and e.round_number = any (case p_cut when 1 then array[1, 2] else array[3] end)
   order by e.round_number limit 1;
  if v_name is not null then return 'Close voting for ' || v_name || ' first'; end if;
  if not exists (
    select 1 from public.events e
     where e.cycle_id = p_cycle_id and e.voting_state = 'closed'
       and e.round_number = any (case p_cut when 1 then array[1, 2] else array[3] end)
  ) then
    return 'No votes to rank on';
  end if;
  return null;
end;
$$;

-- For the Rounds screen. Admins only.
create or replace function public.cut_status(p_cut int)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return private.cut_blocker(private.active_cycle_id(), p_cut);
end;
$$;

-- The ranking table: score, votes per closed round and attendance. Admins only, and
-- empty until the rounds it ranks on are closed. It stays readable after the release.
create or replace function public.cut_board(p_cut int)
returns table (rushee_id uuid, score int, votes jsonb, attended int[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_cycle uuid := private.active_cycle_id();
  v_blocker text;
begin
  perform private.require_admin();
  v_blocker := private.cut_blocker(v_cycle, p_cut);
  if v_blocker is not null and v_blocker <> 'This cut has been released' then
    raise exception '%', v_blocker using errcode = 'P0001';
  end if;
  return query
    select p.rushee_id, p.score,
      (select coalesce(jsonb_object_agg(t.round_number, t.total), '{}'::jsonb) from (
        select e.round_number, coalesce(sum(v.count), 0)::int as total
          from public.events e
          left join public.votes v on v.event_id = e.id and v.rushee_id = p.rushee_id
         where e.cycle_id = v_cycle and e.voting_state = 'closed' and e.round_number <= p_cut + 1
         group by e.round_number) t),
      (select coalesce(array_agg(e.round_number order by e.round_number), '{}') from public.check_ins c
         join public.events e on e.id = c.event_id
        where c.rushee_id = p.rushee_id and e.round_number <= p_cut + 1)
    from private.cut_pool(v_cycle, p_cut) p;
end;
$$;

-- ---------------------------------------------------------------------------
-- The cut
-- ---------------------------------------------------------------------------

-- p_advance: everyone moving on. p_by_hand: everyone an admin decided one by one, in or
-- out. Everybody else has to follow the ranking, so a tie at the cutoff that nobody
-- settled by hand is refused. Returns the cut's revision.
create or replace function private.apply_cut(p_cycle_id uuid, p_cut int, p_advance uuid[], p_by_hand uuid[], p_revision int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cut public.cuts;
  v_blocker text;
  v_round int := p_cut + 1;
  v_old uuid[];
  v_in int;
  v_out int;
begin
  -- One cut or release at a time in a cycle. Not "for update": the cycles row itself does
  -- not change, because rushees can read it.
  perform 1 from public.cycles where id = p_cycle_id for no key update;
  v_blocker := private.cut_blocker(p_cycle_id, p_cut);
  if v_blocker is not null then
    raise exception '%', v_blocker using errcode = 'P0001';
  end if;
  select * into v_cut from public.cuts where cycle_id = p_cycle_id and cut_number = p_cut for update;
  if coalesce(v_cut.revision, 0) <> coalesce(p_revision, 0) then
    raise exception 'Another admin changed this cut' using errcode = 'P0001';
  end if;

  p_advance := coalesce(p_advance, '{}');
  p_by_hand := coalesce(p_by_hand, '{}');
  if exists (select 1 from unnest(p_advance || p_by_hand) u where u is null or u not in (select rushee_id from private.cut_pool(p_cycle_id, p_cut))) then
    raise exception 'Someone in this cut is not in the round' using errcode = 'P0001';
  end if;
  if cardinality(p_advance) = 0 then
    raise exception 'At least one person has to move on' using errcode = 'P0001';
  end if;
  if (select min(score) from private.cut_pool(p_cycle_id, p_cut) where rushee_id = any (p_advance) and rushee_id <> all (p_by_hand))
     <= (select max(score) from private.cut_pool(p_cycle_id, p_cut) where rushee_id <> all (p_advance) and rushee_id <> all (p_by_hand)) then
    raise exception 'Settle the tie at the cutoff first' using errcode = 'P0001';
  end if;

  select coalesce(array_agg(rushee_id) filter (where advance), '{}') into v_old from public.cut_decisions where cut_id = v_cut.id;
  if v_cut.id is null then
    insert into public.cuts (cycle_id, cut_number, made_by) values (p_cycle_id, p_cut, private.my_member_id()) returning * into v_cut;
  else
    update public.cuts set revision = revision + 1, made_by = private.my_member_id(), made_at = now()
     where id = v_cut.id returning * into v_cut;
    delete from public.cut_decisions where cut_id = v_cut.id;
  end if;
  insert into public.cut_decisions (cut_id, rushee_id, advance, by_hand)
  select v_cut.id, p.rushee_id, p.rushee_id = any (p_advance), p.rushee_id = any (p_by_hand)
    from private.cut_pool(p_cycle_id, p_cut) p;

  update public.rushee_pipeline p
     set internal_status = case when d.advance then 'active' else 'cut' end::public.rushee_internal_status,
         current_round = case when d.advance then v_round + 1 else v_round end,
         cut_after_round = case when d.advance then null else v_round end
    from public.cut_decisions d
   where d.cut_id = v_cut.id and p.rushee_id = d.rushee_id;

  select count(*) filter (where advance), count(*) filter (where not advance) into v_in, v_out
    from public.cut_decisions where cut_id = v_cut.id;
  perform private.audit(case when v_cut.revision = 1 then 'cut.make' else 'cut.change' end, 'cuts', v_cut.id, jsonb_build_object(
    'cut_number', p_cut, 'revision', v_cut.revision, 'moving_on', v_in, 'not_moving_on', v_out,
    'advance', to_jsonb(p_advance), 'by_hand', to_jsonb(p_by_hand), 'advance_before', to_jsonb(v_old)));
  return v_cut.revision;
end;
$$;

-- p_revision is the cut the admin was looking at, 0 if there was none.
create or replace function public.make_cut(p_cut int, p_advance uuid[], p_by_hand uuid[], p_revision int)
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  if private.active_cycle_id() is null then
    raise exception 'No active cycle' using errcode = 'P0002';
  end if;
  return private.apply_cut(private.active_cycle_id(), p_cut, p_advance, p_by_hand, p_revision);
end;
$$;

-- ---------------------------------------------------------------------------
-- The release
-- ---------------------------------------------------------------------------

-- Publishes a cut to portals and queues the emails, all or nothing. Releasing again does
-- nothing and returns the same cut.
create or replace function private.apply_release(p_cycle_id uuid, p_cut int, p_revision int, p_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cut public.cuts;
  v_yes public.status_templates;
  v_no public.status_templates;
  v_yes_status public.released_status := case p_cut when 1 then 'invited_next_round' else 'application_open' end;
  v_queued int;
begin
  perform 1 from public.cycles where id = p_cycle_id for no key update;
  select * into v_cut from public.cuts where cycle_id = p_cycle_id and cut_number = p_cut for update;
  if v_cut.id is null then
    raise exception 'Make the cut first' using errcode = 'P0001';
  end if;
  if v_cut.released_at is not null then
    return v_cut.id;
  end if;
  if v_cut.revision is distinct from p_revision then
    raise exception 'The cut changed since you reviewed it' using errcode = 'P0001';
  end if;
  -- Somebody registered after the cut was made and was never decided on.
  if exists (
    select 1 from private.cut_pool(p_cycle_id, p_cut) p
     where not exists (select 1 from public.cut_decisions d where d.cut_id = v_cut.id and d.rushee_id = p.rushee_id)
  ) then
    raise exception 'Someone joined after this cut was made' using errcode = 'P0001';
  end if;

  select * into v_yes from public.status_templates where cycle_id = p_cycle_id and status = v_yes_status;
  select * into v_no from public.status_templates where cycle_id = p_cycle_id and status = 'not_moving_forward';

  -- released_round is the furthest event they are invited to. Someone not moving on keeps
  -- the one they had. From Round 4 on, the application is open to them too.
  update public.rushee_releases r
     set released_status = case when d.advance then v_yes_status else 'not_moving_forward' end,
         released_round = case when d.advance then p_cut + 2 else r.released_round end,
         title = case when d.advance then coalesce(v_yes.title, 'You''re moving on') else coalesce(v_no.title, 'Thank you for rushing') end,
         message = case when d.advance then coalesce(v_yes.body, '') else coalesce(v_no.body, '') end,
         released_at = p_at,
         released_by = auth.uid()
    from public.cut_decisions d
   where d.cut_id = v_cut.id and r.rushee_id = d.rushee_id;

  insert into public.email_log (cycle_id, cut_id, rushee_id, to_email)
  select p_cycle_id, v_cut.id, d.rushee_id, p.email
    from public.cut_decisions d
    join public.rushees r on r.id = d.rushee_id
    join public.profiles p on p.user_id = r.user_id
   where d.cut_id = v_cut.id
  on conflict (cut_id, rushee_id) do nothing;
  get diagnostics v_queued = row_count;

  update public.cuts set released_at = p_at, released_by = private.my_member_id() where id = v_cut.id;
  perform private.audit('cut.release', 'cuts', v_cut.id, jsonb_build_object(
    'cut_number', p_cut, 'revision', v_cut.revision, 'emails_queued', v_queued,
    'moving_on', (select count(*) from public.cut_decisions where cut_id = v_cut.id and advance),
    'not_moving_on', (select count(*) from public.cut_decisions where cut_id = v_cut.id and not advance)));
  return v_cut.id;
end;
$$;

create or replace function public.release_cut(p_cut int, p_revision int)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_admin();
  return private.apply_release(private.active_cycle_id(), p_cut, p_revision, private.cycle_now(private.active_cycle_id()));
end;
$$;

-- ---------------------------------------------------------------------------
-- Sending. The server claims a few emails at a time with the service role, so two
-- senders running at once never take the same one.
-- ---------------------------------------------------------------------------

create or replace function public.claim_release_emails(p_cut_id uuid, p_limit int)
returns table (id uuid, to_email text, send_key uuid, is_test boolean)
language sql
volatile
security definer
set search_path = ''
as $$
  -- Materialized, so the rows are picked once. Inside "where id in (...)" Postgres may
  -- run the pick again for each row and take more than p_limit.
  with picked as materialized (
    -- In id order, which is random: the order must not follow the result.
    select q.id from public.email_log q
     where q.cut_id = p_cut_id and q.status = 'queued'
     order by q.id limit p_limit for update skip locked)
  update public.email_log l
     set status = 'sending', claimed_at = now(), attempts = l.attempts + 1, error = null,
         unsure_since = coalesce(l.unsure_since, now())
    from picked
   where l.id = picked.id
  returning l.id, l.to_email, l.send_key, (select c.is_test from public.cycles c where c.id = l.cycle_id);
$$;

-- p_outcome: sent, skipped, rejected (this try was certainly not sent) or unsure (it may
-- have been). After a clear no the email gets a new key, but only if this was the first
-- unsettled try: an earlier one may have arrived, and then the old key has to stay.
create or replace function public.finish_release_email(p_id uuid, p_outcome text, p_provider_id text default null, p_error text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome not in ('sent', 'skipped', 'rejected', 'unsure') then
    raise exception 'Unknown outcome' using errcode = '22023';
  end if;
  update public.email_log
     set status = case p_outcome when 'sent' then 'sent' when 'skipped' then 'skipped' else 'failed' end::public.email_status,
         sent_at = case when p_outcome = 'sent' then now() end,
         provider_id = p_provider_id,
         error = left(p_error, 300),
         unsure_since = case when p_outcome = 'unsure' or (p_outcome = 'rejected' and unsure_since < claimed_at) then unsure_since end,
         send_key = case when p_outcome = 'rejected' and unsure_since = claimed_at then gen_random_uuid() else send_key end
   where id = p_id and status = 'sending';
end;
$$;

-- Puts failed emails, and any left half done for 5 minutes, back in the queue. One that
-- may already have been delivered goes back only while the provider still remembers its
-- key (24 hours, with an hour to spare). After that a retry could send it twice.
create or replace function public.retry_release_emails(p_cut_id uuid)
returns int
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count int;
begin
  perform private.require_admin();
  if not exists (select 1 from public.cuts where id = p_cut_id and cycle_id in (select private.admin_cycle_ids())) then
    raise exception 'Cut not found' using errcode = 'P0002';
  end if;
  update public.email_log
     set status = 'queued'
   where cut_id = p_cut_id
     and (status = 'failed' or (status = 'sending' and claimed_at < now() - interval '5 minutes'))
     and (unsure_since is null or unsure_since > now() - interval '23 hours');
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform private.audit('email.retry', 'cuts', p_cut_id, jsonb_build_object('emails', v_count));
  end if;
  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- Test cycles run the same cut and release. Service role only, and test cycles only.
-- ---------------------------------------------------------------------------

create or replace function public.test_cycle_cut(p_cycle_id uuid, p_cut int, p_advance uuid[], p_by_hand uuid[])
returns int
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.cycles where id = p_cycle_id and is_test and status = 'active') then
    raise exception 'Not a test cycle' using errcode = 'P0002';
  end if;
  return private.apply_cut(p_cycle_id, p_cut, p_advance, p_by_hand, 0);
end;
$$;

create or replace function public.test_cycle_release(p_cycle_id uuid, p_cut int, p_at timestamptz)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.cycles where id = p_cycle_id and is_test and status = 'active') then
    raise exception 'Not a test cycle' using errcode = 'P0002';
  end if;
  return private.apply_release(p_cycle_id, p_cut,
    (select revision from public.cuts where cycle_id = p_cycle_id and cut_number = p_cut), p_at);
end;
$$;

-- For the test cycle engine, the same ranking an admin sees.
create or replace function public.test_cycle_scores(p_cycle_id uuid, p_cut int)
returns table (rushee_id uuid, score int)
language sql
stable
security definer
set search_path = ''
as $$
  select p.rushee_id, p.score from private.cut_pool(p_cycle_id, p_cut) p
   where exists (select 1 from public.cycles c where c.id = p_cycle_id and c.is_test);
$$;

-- ---------------------------------------------------------------------------
-- Messages. The application opens with the Cut 2 release, before interviews are booked.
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
    (p_cycle_id, 'application_open', 'You''re moving on',
     'You''re invited to Aftermath, and your application is open. Details are below.'),
    (p_cycle_id, 'interview_booked', 'Your interview is booked',
     'You''re all set. Your interview time and room are below. Please arrive five minutes early.'),
    (p_cycle_id, 'final_decision', 'Final decision',
     'Thank you for going through rush with us. A member of the chapter will reach out to you directly.');
$$;

-- Only where nobody has edited the old default.
update public.status_templates
   set title = 'You''re moving on',
       body = 'You''re invited to Aftermath, and your application is open. Details are below.'
 where status = 'application_open'
   and title = 'Your application is open'
   and body = 'You''re invited to apply. Complete your application and book an interview time before the deadline.';

-- ---------------------------------------------------------------------------
-- Test cycles from before this change made Cut 1 and released it in one go, without a
-- record of it. Their "cut1" stage is now called "release1".
-- ---------------------------------------------------------------------------

with made as (
  insert into public.cuts (cycle_id, cut_number, made_at, released_at)
  select c.id, 1, max(rr.released_at), max(rr.released_at)
    from public.cycles c
    join public.rushees r on r.cycle_id = c.id
    join public.rushee_releases rr on rr.rushee_id = r.id
   where c.is_test and c.test_config ->> 'stage' in ('cut1', 'round3')
     and rr.released_status in ('invited_next_round', 'not_moving_forward')
   group by c.id
  returning id, cycle_id
)
insert into public.cut_decisions (cut_id, rushee_id, advance)
select m.id, r.id, p.internal_status = 'active'
  from made m
  join public.rushees r on r.cycle_id = m.cycle_id
  join public.rushee_pipeline p on p.rushee_id = r.id;

update public.cycles set test_config = jsonb_set(test_config, '{stage}', '"release1"')
 where is_test and test_config ->> 'stage' = 'cut1';

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function public.cut_status(int) from public, anon;
grant execute on function public.cut_status(int) to authenticated;
revoke all on function public.cut_board(int) from public, anon;
grant execute on function public.cut_board(int) to authenticated;
revoke all on function public.make_cut(int, uuid[], uuid[], int) from public, anon;
grant execute on function public.make_cut(int, uuid[], uuid[], int) to authenticated;
revoke all on function public.release_cut(int, int) from public, anon;
grant execute on function public.release_cut(int, int) to authenticated;
revoke all on function public.retry_release_emails(uuid) from public, anon;
grant execute on function public.retry_release_emails(uuid) to authenticated;

revoke all on function public.claim_release_emails(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_release_emails(uuid, int) to service_role;
revoke all on function public.finish_release_email(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_release_email(uuid, text, text, text) to service_role;
revoke all on function public.test_cycle_cut(uuid, int, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.test_cycle_cut(uuid, int, uuid[], uuid[]) to service_role;
revoke all on function public.test_cycle_release(uuid, int, timestamptz) from public, anon, authenticated;
grant execute on function public.test_cycle_release(uuid, int, timestamptz) to service_role;
revoke all on function public.test_cycle_scores(uuid, int) from public, anon, authenticated;
grant execute on function public.test_cycle_scores(uuid, int) to service_role;

revoke all on function private.cut_pool(uuid, int) from public;
revoke all on function private.cut_blocker(uuid, int) from public;
revoke all on function private.apply_cut(uuid, int, uuid[], uuid[], int) from public;
revoke all on function private.apply_release(uuid, int, int, timestamptz) from public;
