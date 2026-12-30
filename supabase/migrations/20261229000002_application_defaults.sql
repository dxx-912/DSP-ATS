-- The chapter's application questions, and a default deadline: 11:59 PM Pacific on the day
-- of Round 4 (Aftermath). Admins can change both on the Cycle screen.

create or replace function private.add_default_questions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.application_questions (cycle_id, prompt, char_limit, sort_order) values
    (new.id, 'Why do you want to join DSP and what makes you a good candidate?', 1500, 1),
    (new.id, 'What are your professional aspirations and how do you plan to achieve them?', 1500, 2);
  return null;
end;
$$;

-- Cycles that still have exactly the three placeholders, and no submitted application.
do $$
declare
  v_old text[] := array[
    'Why do you want to join Delta Sigma Pi?',
    'Tell us about a goal you worked hard for. What did you do, and what happened?',
    'What would you bring to the chapter?'];
  v_cycle uuid;
begin
  for v_cycle in
    select q.cycle_id from public.application_questions q
    where not exists (
      select 1 from public.applications a join public.rushees r on r.id = a.rushee_id
      where r.cycle_id = q.cycle_id and a.submitted_at is not null)
    group by q.cycle_id
    having array_agg(q.prompt order by q.sort_order) = v_old
  loop
    update public.application_questions set prompt = 'Why do you want to join DSP and what makes you a good candidate?'
     where cycle_id = v_cycle and prompt = v_old[1];
    update public.application_questions set prompt = 'What are your professional aspirations and how do you plan to achieve them?'
     where cycle_id = v_cycle and prompt = v_old[2];
    delete from public.application_questions where cycle_id = v_cycle and prompt = v_old[3];
  end loop;
end;
$$;

create or replace function private.default_deadline(p_round4_start timestamptz)
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select ((p_round4_start at time zone 'America/Los_Angeles')::date + time '23:59') at time zone 'America/Los_Angeles';
$$;

-- Follows the Round 4 date, unless an admin set a different deadline.
create or replace function private.follow_round4()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old timestamptz := case when tg_op = 'UPDATE' then private.default_deadline(old.starts_at) end;
begin
  update public.cycles
     set application_deadline = private.default_deadline(new.starts_at)
   where id = new.cycle_id
     and (application_deadline is null or application_deadline = v_old)
     and application_deadline is distinct from private.default_deadline(new.starts_at);
  return null;
end;
$$;
create trigger events_round4_deadline_insert
  after insert on public.events
  for each row when (new.round_number = 4)
  execute function private.follow_round4();
create trigger events_round4_deadline_update
  after update of starts_at on public.events
  for each row when (new.round_number = 4 and new.starts_at is distinct from old.starts_at)
  execute function private.follow_round4();

update public.cycles c
   set application_deadline = private.default_deadline(e.starts_at)
  from public.events e
 where e.cycle_id = c.id and e.round_number = 4 and e.starts_at is not null
   and c.application_deadline is null and c.status <> 'closed';

revoke all on function private.default_deadline(timestamptz) from public;
revoke all on function private.follow_round4() from public;
