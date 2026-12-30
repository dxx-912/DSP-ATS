-- Applications: short answers, a resume PDF and a transcript PDF.
--
--   * The application opens with the Cut 2 release, for everyone moving on. It checks
--     rushee_releases and never the pipeline, so a refusal cannot reveal an unreleased cut.
--   * Drafts save as they type. After submitting, only an admin can reopen it. A reopened
--     application can be sent after the deadline.
--   * Actives read submitted answers and resumes. Transcripts are for the rushee who
--     uploaded them and admins. Every other person gets the same "File not found".
--   * The two buckets have no storage policies, like photos: only the server can read,
--     link, upload or delete. It asks open_application_file() first, which also logs
--     every transcript an admin opens.

create type public.application_status as enum ('draft', 'submitted', 'reopened');
create type public.application_file_kind as enum ('resume', 'transcript');

alter table public.cycles add column application_deadline timestamptz;
grant update (application_deadline) on table public.cycles to authenticated;

create table public.application_questions (
  id uuid primary key default gen_random_uuid(),
  cycle_id uuid not null references public.cycles (id) on delete cascade,
  prompt text not null check (char_length(btrim(prompt)) between 1 and 500),
  char_limit int not null default 1500 check (char_limit between 50 and 5000),
  sort_order int not null default 1 check (sort_order between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index application_questions_cycle_idx on public.application_questions (cycle_id, sort_order);
create trigger application_questions_updated_at
  before update on public.application_questions
  for each row execute function private.set_updated_at();

create table public.applications (
  id uuid primary key default gen_random_uuid(),
  rushee_id uuid not null unique references public.rushees (id) on delete cascade,
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  status public.application_status not null default 'draft',
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status <> 'submitted' or submitted_at is not null)
);
create trigger applications_updated_at
  before update on public.applications
  for each row execute function private.set_updated_at();

-- Its own table, so the transcript can be restricted by row.
create table public.application_files (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  kind public.application_file_kind not null,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  size_bytes int not null check (size_bytes > 0),
  uploaded_at timestamptz not null default now(),
  unique (application_id, kind)
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('resumes', 'resumes', false, 10485760, array['application/pdf']),
  ('transcripts', 'transcripts', false, 10485760, array['application/pdf'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Who may do what
-- ---------------------------------------------------------------------------

-- They were told they are moving on to Aftermath, in a cycle that is running.
create or replace function private.application_open(p_rushee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.rushee_releases rr
    join public.rushees r on r.id = rr.rushee_id
    join public.cycles c on c.id = r.cycle_id
    where rr.rushee_id = p_rushee_id
      and c.status = 'active'
      and rr.released_round >= 4
      and rr.released_status not in ('not_moving_forward', 'final_decision')
  );
$$;

-- Null if it can be changed now, else why not.
create or replace function private.application_locked(p_rushee_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_status public.application_status;
  v_cycle public.cycles;
begin
  if p_rushee_id is null or not private.application_open(p_rushee_id) then
    return 'The application is not open';
  end if;
  select a.status into v_status from public.applications a where a.rushee_id = p_rushee_id;
  if v_status = 'reopened' then
    return null;
  elsif v_status = 'submitted' then
    return 'Already submitted';
  end if;
  select c.* into v_cycle from public.cycles c join public.rushees r on r.cycle_id = c.id where r.id = p_rushee_id;
  if v_cycle.application_deadline is not null and private.cycle_now(v_cycle.id) >= v_cycle.application_deadline then
    return 'The deadline has passed';
  end if;
  return null;
end;
$$;

alter table public.application_questions enable row level security;
alter table public.applications enable row level security;
alter table public.application_files enable row level security;
revoke all on table public.application_questions, public.applications, public.application_files from anon, authenticated;
grant select on table public.application_questions, public.applications, public.application_files to authenticated;
grant insert (cycle_id, prompt, char_limit, sort_order), update (prompt, char_limit, sort_order), delete
  on table public.application_questions to authenticated;
grant select, insert, update, delete
  on table public.application_questions, public.applications, public.application_files to service_role;

create policy application_questions_select on public.application_questions
  for select to authenticated
  using (
    cycle_id in (select private.admin_cycle_ids())
    or (
      cycle_id = (select private.active_cycle_id())
      and ((select private.is_member()) or (select private.application_open(private.my_rushee_id())))
    )
  );
create policy application_questions_insert on public.application_questions
  for insert to authenticated with check (cycle_id in (select private.admin_cycle_ids()));
create policy application_questions_update on public.application_questions
  for update to authenticated
  using (cycle_id in (select private.admin_cycle_ids()))
  with check (cycle_id in (select private.admin_cycle_ids()));
create policy application_questions_delete on public.application_questions
  for delete to authenticated using (cycle_id in (select private.admin_cycle_ids()));

-- Actives see an application once it has been submitted, not a draft in progress.
create policy applications_select on public.applications
  for select to authenticated
  using (
    rushee_id = (select private.my_rushee_id())
    or rushee_id in (select private.admin_rushee_ids())
    or (submitted_at is not null and (select private.is_member()) and private.rushee_in_active_cycle(rushee_id))
  );

-- The inner select runs with the reader's own access to applications.
create policy application_files_select on public.application_files
  for select to authenticated
  using (
    exists (
      select 1 from public.applications a
      where a.id = application_id
        and (kind = 'resume' or a.rushee_id = (select private.my_rushee_id()) or (select private.is_admin()))
    )
  );

-- ---------------------------------------------------------------------------
-- Questions
-- ---------------------------------------------------------------------------

-- Questions lock once someone has submitted answers to them. The cycle row is locked so a
-- change and a first submission cannot pass each other.
create or replace function private.guard_question_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cycle uuid := case when tg_op = 'INSERT' then new.cycle_id else old.cycle_id end;
begin
  perform 1 from public.cycles where id = v_cycle for no key update;
  -- Not found: the whole cycle is being deleted.
  if found and exists (
    select 1 from public.applications a join public.rushees r on r.id = a.rushee_id
    where r.cycle_id = v_cycle and a.submitted_at is not null
  ) then
    raise exception 'Someone has already submitted an application' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger application_questions_guard
  before insert or update or delete on public.application_questions
  for each row execute function private.guard_question_change();

-- Placeholders. Admins edit them on the Cycle screen.
create or replace function private.add_default_questions()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.application_questions (cycle_id, prompt, char_limit, sort_order) values
    (new.id, 'Why do you want to join Delta Sigma Pi?', 1500, 1),
    (new.id, 'Tell us about a goal you worked hard for. What did you do, and what happened?', 1500, 2),
    (new.id, 'What would you bring to the chapter?', 1500, 3);
  return null;
end;
$$;
create trigger cycles_default_questions
  after insert on public.cycles
  for each row execute function private.add_default_questions();

insert into public.application_questions (cycle_id, prompt, char_limit, sort_order)
select c.id, q.prompt, 1500, q.n
from public.cycles c
cross join (values
  (1, 'Why do you want to join Delta Sigma Pi?'),
  (2, 'Tell us about a goal you worked hard for. What did you do, and what happened?'),
  (3, 'What would you bring to the chapter?')) as q (n, prompt)
where c.status <> 'closed';

-- ---------------------------------------------------------------------------
-- The rushee's side
-- ---------------------------------------------------------------------------

-- No row unless the application is open to the caller.
create or replace function public.my_application()
returns table (rushee_id uuid, status public.application_status, submitted_at timestamptz, answers jsonb, deadline timestamptz, editable boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, a.status, a.submitted_at, coalesce(a.answers, '{}'::jsonb), c.application_deadline,
         private.application_locked(r.id) is null
  from public.rushees r
  join public.cycles c on c.id = r.cycle_id
  left join public.applications a on a.rushee_id = r.id
  where r.id = private.my_rushee_id() and private.application_open(r.id);
$$;

-- Locks the application, making it on first use, and refuses if it cannot be changed.
create or replace function private.lock_application(p_rushee_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_problem text := private.application_locked(p_rushee_id);
begin
  if v_problem is not null then
    raise exception '%', v_problem using errcode = 'P0001';
  end if;
  insert into public.applications (rushee_id) values (p_rushee_id) on conflict (rushee_id) do nothing;
  select id into v_id from public.applications where rushee_id = p_rushee_id for update;
  return v_id;
end;
$$;

-- Saves the answers sent and leaves the rest. p_rushee_id is who the page was opened as:
-- a tab left open must not write into the application of whoever is signed in now.
create or replace function private.write_answers(p_rushee_id uuid, p_answers jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_clean jsonb;
begin
  if private.my_rushee_id() is distinct from p_rushee_id or p_rushee_id is null then
    raise exception 'Signed in as someone else' using errcode = '42501';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' then
    raise exception 'Invalid answers' using errcode = '22023';
  end if;
  v_id := private.lock_application(p_rushee_id);
  -- Checked again under the lock: another tab may have just submitted.
  if (select status from public.applications where id = v_id) = 'submitted' then
    raise exception 'Already submitted' using errcode = 'P0001';
  end if;
  -- Answers to questions an admin has since removed are dropped.
  select coalesce(jsonb_object_agg(q.id::text, p_answers -> q.id::text), '{}'::jsonb) into v_clean
    from public.application_questions q
    join public.rushees r on r.cycle_id = q.cycle_id
   where r.id = p_rushee_id and jsonb_typeof(p_answers -> q.id::text) = 'string';
  if exists (select 1 from jsonb_each_text(v_clean) e where char_length(e.value) > 10000) then
    raise exception 'An answer is too long' using errcode = '22023';
  end if;
  update public.applications set answers = answers || v_clean where id = v_id;
  return v_id;
end;
$$;

create or replace function public.save_application(p_rushee_id uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.write_answers(p_rushee_id, p_answers);
end;
$$;

-- Saves what is on their screen and submits it, all or nothing.
create or replace function public.submit_application(p_rushee_id uuid, p_answers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.write_answers(p_rushee_id, p_answers);
  v_cycle uuid;
  v_answers jsonb;
  v_final jsonb;
begin
  select r.cycle_id into v_cycle from public.rushees r where r.id = p_rushee_id;
  perform 1 from public.cycles where id = v_cycle for share;
  select answers into v_answers from public.applications where id = v_id;
  if exists (
    select 1 from public.application_questions q
    where q.cycle_id = v_cycle and btrim(coalesce(v_answers ->> q.id::text, ''), E' \t\r\n') = ''
  ) then
    raise exception 'Answer every question' using errcode = '22023';
  end if;
  if exists (
    select 1 from public.application_questions q
    where q.cycle_id = v_cycle and char_length(v_answers ->> q.id::text) > q.char_limit
  ) then
    raise exception 'An answer is too long' using errcode = '22023';
  end if;
  if not exists (select 1 from public.application_files where application_id = v_id and kind = 'resume') then
    raise exception 'Add your resume' using errcode = '22023';
  end if;
  if not exists (select 1 from public.application_files where application_id = v_id and kind = 'transcript') then
    raise exception 'Add your transcript' using errcode = '22023';
  end if;
  select coalesce(jsonb_object_agg(q.id::text, v_answers -> q.id::text), '{}'::jsonb) into v_final
    from public.application_questions q where q.cycle_id = v_cycle;
  update public.applications
     set answers = v_final, status = 'submitted', submitted_at = private.cycle_now(v_cycle)
   where id = v_id;
end;
$$;

-- Server only (service role), after it has checked that the stored file is a PDF.
create or replace function public.attach_application_file(
  p_rushee_id uuid, p_kind public.application_file_kind, p_path text, p_name text, p_size int
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := private.lock_application(p_rushee_id);
  v_cycle uuid;
begin
  if (select status from public.applications where id = v_id) = 'submitted' then
    raise exception 'Already submitted' using errcode = 'P0001';
  end if;
  select cycle_id into v_cycle from public.rushees where id = p_rushee_id;
  if p_path !~ ('^' || v_cycle || '/' || p_rushee_id || '/' || p_kind || '-[0-9a-f-]{36}\.pdf$')
     or not exists (select 1 from storage.objects o where o.bucket_id = p_kind || 's' and o.name = p_path) then
    raise exception 'File not found' using errcode = 'P0002';
  end if;
  insert into public.application_files (application_id, kind, storage_path, file_name, size_bytes)
  values (v_id, p_kind, p_path, p_name, p_size)
  on conflict (application_id, kind) do update
    set storage_path = excluded.storage_path, file_name = excluded.file_name,
        size_bytes = excluded.size_bytes, uploaded_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Opening files, and reopening an application
-- ---------------------------------------------------------------------------

-- Where a file is, if the caller may open it. The server then makes a link that lasts
-- minutes. An admin opening a transcript is logged here, before anything is returned.
create or replace function public.open_application_file(p_file_id uuid)
returns table (bucket text, path text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_file public.application_files;
  v_app public.applications;
  v_own boolean;
  v_admin boolean;
begin
  select * into v_file from public.application_files f where f.id = p_file_id;
  select * into v_app from public.applications a where a.id = v_file.application_id;
  v_own := coalesce(v_app.rushee_id = private.my_rushee_id(), false);
  v_admin := private.is_admin() and v_app.rushee_id in (select private.admin_rushee_ids());
  if v_app.id is null or not (
    v_own
    or coalesce(v_admin, false)
    or (v_file.kind = 'resume' and v_app.submitted_at is not null
        and private.is_member() and private.rushee_in_active_cycle(v_app.rushee_id))
  ) then
    raise exception 'File not found' using errcode = 'P0002';
  end if;
  if v_file.kind = 'transcript' and not v_own then
    perform private.audit('transcript.view', 'application_files', v_file.id,
      jsonb_build_object('rushee_id', v_app.rushee_id));
  end if;
  return query select v_file.kind::text || 's', v_file.storage_path;
end;
$$;

-- Lets one rushee change and submit again, or submit late.
create or replace function public.reopen_application(p_rushee_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.application_status;
begin
  perform private.require_admin();
  if not private.rushee_in_active_cycle(p_rushee_id) or not private.application_open(p_rushee_id) then
    raise exception 'The application is not open to this rushee' using errcode = 'P0001';
  end if;
  insert into public.applications (rushee_id) values (p_rushee_id) on conflict (rushee_id) do nothing;
  select status into v_old from public.applications where rushee_id = p_rushee_id for update;
  if v_old = 'reopened' then
    return;
  end if;
  update public.applications set status = 'reopened' where rushee_id = p_rushee_id;
  perform private.audit('application.reopen', 'applications',
    (select id from public.applications where rushee_id = p_rushee_id),
    jsonb_build_object('rushee_id', p_rushee_id, 'from', v_old));
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------

revoke all on function private.application_open(uuid) from public;
grant execute on function private.application_open(uuid) to authenticated, service_role;
revoke all on function private.application_locked(uuid) from public;
revoke all on function private.guard_question_change() from public;
revoke all on function private.add_default_questions() from public;
revoke all on function private.lock_application(uuid) from public;
revoke all on function private.write_answers(uuid, jsonb) from public;

revoke all on function public.my_application() from public, anon;
grant execute on function public.my_application() to authenticated;
revoke all on function public.save_application(uuid, jsonb) from public, anon;
grant execute on function public.save_application(uuid, jsonb) to authenticated;
revoke all on function public.submit_application(uuid, jsonb) from public, anon;
grant execute on function public.submit_application(uuid, jsonb) to authenticated;
revoke all on function public.open_application_file(uuid) from public, anon;
grant execute on function public.open_application_file(uuid) to authenticated;
revoke all on function public.reopen_application(uuid) from public, anon;
grant execute on function public.reopen_application(uuid) to authenticated;
revoke all on function public.attach_application_file(uuid, public.application_file_kind, text, text, int) from public, anon, authenticated;
grant execute on function public.attach_application_file(uuid, public.application_file_kind, text, text, int) to service_role;
