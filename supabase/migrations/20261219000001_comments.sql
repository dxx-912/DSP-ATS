-- Comments: short notes actives leave on a rushee's profile.
--
--   * Any approved active or admin can comment on any rushee in the active cycle, with
--     their name shown. Everyone who can see the rushee's profile reads every comment.
--   * Authors edit and delete their own. Admins can delete any. Deleting hides the
--     comment (deleted_at) and keeps the row.
--   * A comment added while an event is on is tagged to that event, by the cycle's clock.
--   * Rushees and pending members read nothing, by any route. Writes go through the
--     functions below; the table itself is read only.

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  rushee_id uuid not null references public.rushees (id) on delete cascade,
  author_member_id uuid not null references public.members (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by_member_id uuid references public.members (id) on delete set null
);

create index comments_rushee_idx on public.comments (rushee_id, created_at desc) where deleted_at is null;
create index comments_author_idx on public.comments (author_member_id);
create index comments_event_idx on public.comments (event_id);

-- Who can read a rushee's comments: admins for every cycle they can see, approved
-- actives for the active cycle only. Nobody else.
create or replace function private.can_read_comments(p_rushee_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_member()
    and (
      private.rushee_in_active_cycle(p_rushee_id)
      or (private.is_admin() and p_rushee_id in (select private.admin_rushee_ids()))
    );
$$;

alter table public.comments enable row level security;
revoke all on table public.comments from anon, authenticated;
grant select on table public.comments to authenticated;
grant select, insert, update, delete on table public.comments to service_role;

create policy comments_select on public.comments
  for select to authenticated
  using (deleted_at is null and private.can_read_comments(rushee_id));

-- The event on in the rushee's cycle right now: check-in is open, or the clock is inside
-- its start and end.
create or replace function private.event_on_now(p_cycle_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.events e
  where e.cycle_id = p_cycle_id
    and (
      e.checkin_open
      or (e.starts_at is not null and e.ends_at is not null
          and e.starts_at <= private.cycle_now(p_cycle_id) and e.ends_at > private.cycle_now(p_cycle_id))
    )
  order by e.checkin_open desc, e.round_number
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Writes
-- ---------------------------------------------------------------------------

create or replace function private.comment_body(p_body text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v text := btrim(coalesce(p_body, ''));
begin
  if v = '' then
    raise exception 'Write something first' using errcode = '22023';
  end if;
  if char_length(v) > 1000 then
    raise exception 'Keep it under 1000 characters' using errcode = '22023';
  end if;
  return v;
end;
$$;

create or replace function public.add_comment(p_rushee_id uuid, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id();
  v_cycle uuid;
  v_id uuid;
begin
  if v_member is null then
    raise exception 'Approved actives only' using errcode = '42501';
  end if;
  select r.cycle_id into v_cycle from public.rushees r
   where r.id = p_rushee_id and r.cycle_id = private.active_cycle_id();
  if v_cycle is null then
    raise exception 'Rushee not found' using errcode = 'P0002';
  end if;
  insert into public.comments (rushee_id, author_member_id, event_id, body)
  values (p_rushee_id, v_member, private.event_on_now(v_cycle), private.comment_body(p_body))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.edit_comment(p_comment_id uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id();
begin
  if v_member is null then
    raise exception 'Approved actives only' using errcode = '42501';
  end if;
  update public.comments c
     set body = private.comment_body(p_body), edited_at = now()
   where c.id = p_comment_id and c.author_member_id = v_member and c.deleted_at is null
     and private.rushee_in_active_cycle(c.rushee_id);
  if not found then
    raise exception 'Comment not found' using errcode = 'P0002';
  end if;
end;
$$;

-- Your own, or any as an admin. An admin removing someone else's is written to audit_log.
create or replace function public.delete_comment(p_comment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member uuid := private.my_member_id();
  v_row public.comments;
begin
  if v_member is null then
    raise exception 'Approved actives only' using errcode = '42501';
  end if;
  select * into v_row from public.comments c
   where c.id = p_comment_id and c.deleted_at is null and private.can_read_comments(c.rushee_id)
     for update;
  if v_row.id is null or (v_row.author_member_id <> v_member and not private.is_admin()) then
    raise exception 'Comment not found' using errcode = 'P0002';
  end if;
  update public.comments set deleted_at = now(), deleted_by_member_id = v_member where id = v_row.id;
  if v_row.author_member_id <> v_member then
    perform private.audit('comment.delete', 'comments', v_row.id,
      jsonb_build_object('rushee_id', v_row.rushee_id, 'author_member_id', v_row.author_member_id));
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Reading, with the author's name and the event's
-- ---------------------------------------------------------------------------

-- Newest first. Empty for anyone who cannot read the rushee's comments.
create or replace function public.rushee_comments(p_rushee_id uuid)
returns table (
  id uuid, author_name text, mine boolean, event_name text, body text, created_at timestamptz, edited_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, coalesce(p.full_name, 'An active'), c.author_member_id = private.my_member_id(), e.name,
         c.body, c.created_at, c.edited_at
  from public.comments c
  join public.members m on m.id = c.author_member_id
  left join public.profiles p on p.user_id = m.user_id
  left join public.events e on e.id = c.event_id
  where c.rushee_id = p_rushee_id and c.deleted_at is null and private.can_read_comments(p_rushee_id)
  order by c.created_at desc, c.id;
$$;

-- How many comments each rushee in the active cycle has, for the cut screen and lists.
create or replace function public.comment_counts()
returns table (rushee_id uuid, comments bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select c.rushee_id, count(*)
  from public.comments c
  join public.rushees r on r.id = c.rushee_id
  where c.deleted_at is null and r.cycle_id = private.active_cycle_id() and private.is_member()
  group by c.rushee_id;
$$;

revoke all on function private.can_read_comments(uuid) from public;
-- Called by the select policy, as the reader.
grant execute on function private.can_read_comments(uuid) to authenticated, service_role;
revoke all on function private.event_on_now(uuid) from public;
revoke all on function private.comment_body(text) from public;
revoke all on function public.add_comment(uuid, text) from public, anon;
grant execute on function public.add_comment(uuid, text) to authenticated;
revoke all on function public.edit_comment(uuid, text) from public, anon;
grant execute on function public.edit_comment(uuid, text) to authenticated;
revoke all on function public.delete_comment(uuid) from public, anon;
grant execute on function public.delete_comment(uuid) to authenticated;
revoke all on function public.rushee_comments(uuid) from public, anon;
grant execute on function public.rushee_comments(uuid) to authenticated;
revoke all on function public.comment_counts() from public, anon;
grant execute on function public.comment_counts() to authenticated;
