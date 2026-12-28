-- Admin view of a test cycle ends by itself after 12 hours, so an admin never stays in a
-- test cycle for days without noticing. Signing in again ends it too (see login/actions.ts).
-- While a test rush is playing on the cycle, admin view stays on until the run ends.

-- The test cycle the caller has in admin view, else null. The only reader of admin_test_focus.
create or replace function private.my_test_focus()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
  from private.admin_test_focus f
  join public.cycles c on c.id = f.cycle_id
  where f.user_id = auth.uid() and c.status = 'active' and c.is_test and private.is_admin()
    and (
      f.created_at > now() - interval '12 hours'
      or exists (
        select 1 from public.test_runs r
        where r.cycle_id = c.id and r.status in ('starting', 'running', 'checking')
      )
    );
$$;

revoke all on function private.my_test_focus() from public;

create or replace function private.active_cycle_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when private.is_test_persona() then (
      select c.id
      from public.test_personas tp
      join public.cycles c on c.id = tp.cycle_id
      where tp.user_id = auth.uid() and c.status = 'active' and c.is_test
    )
    else coalesce(
      private.my_test_focus(),
      (select c.id from public.cycles c where c.status = 'active' and not c.is_test limit 1)
    )
  end;
$$;

create or replace function public.my_test_context()
returns table (mode text, cycle_id uuid, cycle_name text, persona_kind public.test_persona_kind, persona_label text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'persona', c.id, c.name, tp.kind, tp.label
  from public.test_personas tp
  join public.cycles c on c.id = tp.cycle_id
  where tp.user_id = auth.uid()
  union all
  select 'admin_focus', c.id, c.name, null, null
  from public.cycles c
  where c.id = private.my_test_focus();
$$;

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
        not private.is_test_persona()
        and r.cycle_id = private.my_test_focus()
      )
    )
  order by r.created_at desc
  limit 1;
$$;
