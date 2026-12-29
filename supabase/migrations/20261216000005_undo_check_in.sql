-- Undo a check-in, for when the door taps the wrong person. Admins only.
--   * Votes they received in that round are removed, which gives those votes back to
--     the people who cast them.
--   * Refused once voting has closed, because the totals are final by then.

-- Returns the selfie's path so the server can delete the file, or null.
-- It does not say how many votes were removed, to the caller or in the audit log:
-- while a round is open that number would be a tally.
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
  delete from public.votes where event_id = p_event_id and rushee_id = p_rushee_id;

  perform private.audit('check_in.undo', 'rushees', p_rushee_id,
    jsonb_build_object('event_id', p_event_id, 'method', v_check_in.method, 'checked_in_at', v_check_in.created_at));
  return v_check_in.photo_path;
end;
$$;

revoke all on function public.undo_check_in(uuid, uuid) from public, anon;
grant execute on function public.undo_check_in(uuid, uuid) to authenticated;
