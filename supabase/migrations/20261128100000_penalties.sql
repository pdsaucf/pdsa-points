-- ===========================================================================
-- 32. PENALTIES
-- ===========================================================================
-- docs/11-penalties.md. Two kinds of deduction, both taken from one category
-- and both counted wherever credit is counted (totals, the Honorary rule).
--
-- A NO-SHOW PENALTY IS A RULE ON THE EVENT, AND IT IS COMPUTED. An officer
-- sets points, a category and a grace period on an event with a sign-up form.
-- A member who confirmed, held a going spot, and has no approved or pending
-- attendance on the event loses those points once the grace period after the
-- event has passed. Nothing runs to apply it, exactly as nothing runs to drop
-- a sign-up: attendance added late takes the penalty away at the next read,
-- and an officer can waive any one of them.
--
-- A MANUAL PENALTY IS A ROW. Any officer types the points, the category and
-- a reason. Removing one keeps the row and stamps it, and both are audited.
--
-- WHAT THE PORTAL SHOWS. A member's own applied penalties, with the reason,
-- through portal_attendance(). The rule itself (points and category, never a
-- name) on portal_events(), on the confirm page, and in the confirmation
-- email, so nobody confirms without seeing it.
begin;
set local search_path = public, extensions, pg_temp;

-- ---------------------------------------------------------------------------
-- The rule on an event
-- ---------------------------------------------------------------------------
-- Its own table, not columns on events: a category referenced from events is
-- what invariant 5 forbids, and this keeps the reference on delete restrict
-- like every other one (invariant 4).
create table event_noshow_penalties (
  event_id    uuid primary key references events on delete cascade,
  category_id uuid not null references categories on delete restrict,
  points      numeric not null check (points > 0 and points <= 100),
  grace_days  int not null default 2 check (grace_days between 0 and 30)
);

comment on table event_noshow_penalties is
  'The no-show penalty on an event with a sign-up form: points taken from category_id from every member who confirmed a going spot and did not attend, grace_days after the event. Written only through save_event().';

alter table event_signups
  add column penalty_waived_at timestamptz,
  add column penalty_waived_by uuid references auth.users on delete set null;

comment on column event_signups.penalty_waived_at is
  'An officer waived this sign-ups no-show penalty. set_noshow_penalty_waived() only.';

-- ---------------------------------------------------------------------------
-- Manual penalties
-- ---------------------------------------------------------------------------
create table member_penalties (
  id               uuid primary key default gen_random_uuid(),
  member_id        uuid not null references members on delete restrict,
  academic_year_id uuid not null references academic_years on delete restrict,
  category_id      uuid not null references categories on delete restrict,
  points           numeric not null check (points > 0 and points <= 100),
  reason           text not null check (length(btrim(reason)) between 1 and 300),
  occurred_on      date not null default (now() at time zone 'America/New_York')::date,
  created_by       uuid references auth.users on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  removed_at       timestamptz,
  removed_by       uuid references auth.users on delete set null
);

create index member_penalties_member on member_penalties (member_id, academic_year_id)
  where removed_at is null;

comment on table member_penalties is
  'Points an officer took from a member, with the reason the member sees. Written only by add_member_penalty() and remove_member_penalty(). Removed rows stay.';

alter table event_noshow_penalties enable row level security;
alter table member_penalties       enable row level security;

revoke all on event_noshow_penalties, member_penalties from public, anon, authenticated;
grant select on event_noshow_penalties, member_penalties to authenticated;
grant all on event_noshow_penalties, member_penalties to service_role;

create policy noshow_penalties_read_staff on event_noshow_penalties
  for select to authenticated using ((select fn_is_staff()));
create policy member_penalties_read_staff on member_penalties
  for select to authenticated using ((select fn_is_staff()));

-- ---------------------------------------------------------------------------
-- Spots as they were at the start
-- ---------------------------------------------------------------------------
-- Who held a going spot is decided by the number of spots at the start of the
-- event. Until an officer changes the figure after that, the figure on the
-- event IS that number; the first change after the start keeps the old one
-- here, so a later edit cannot move a waitlisted member into a penalty.
alter table events
  add column signup_capacity_frozen   boolean not null default false,
  add column signup_capacity_at_start int;

comment on column events.signup_capacity_at_start is
  'Spots when the event started, kept by the first change to signup_capacity after the start. Read only when signup_capacity_frozen. Null is unlimited.';

create function fn_event_capacity_at_start() returns trigger
language plpgsql
set search_path = public, extensions, pg_temp
as $$
begin
  if not old.signup_capacity_frozen
     and new.signup_capacity is distinct from old.signup_capacity
     and now() >= fn_signup_closes_at(null, old.starts_at, old.occurred_on) then
    new.signup_capacity_frozen := true;
    new.signup_capacity_at_start := old.signup_capacity;
  end if;
  return new;
end
$$;

revoke all on function fn_event_capacity_at_start() from public, anon, authenticated;

create trigger events_capacity_at_start
  before update of signup_capacity on events
  for each row execute function fn_event_capacity_at_start();

-- ---------------------------------------------------------------------------
-- Who owes a no-show penalty
-- ---------------------------------------------------------------------------
-- One row per member sign-up, on an event with the rule, that held a
-- confirmed, going spot WHEN THE EVENT STARTED and turned into no approved or
-- pending attendance. applies_at is the end of the event plus the grace
-- period; a row before it is shown to officers as coming, and counts for
-- nothing.
--
-- Everything is judged as of the start (fn_signup_closes_at with no close
-- time: starts_at, or the end of the day with no time), never as of now, so
-- nothing done after the event moves anybody into or out of a penalty:
--
--   * confirmed by the start, and created before it (somebody an officer adds
--     afterwards was never a no-show)
--   * a member who cancels their own sign-up after the start still owes it.
--     An officer removing the sign-up is an officer excusing it
--   * the place in line counts only the sign-ups ahead that were live at the
--     start: not cancelled by then, and not dropped by then
--   * spots are events.signup_capacity, or the figure it had at the start
--     when an officer has changed it since (fn_event_capacity_at_start)
--
-- The count stays on one event's index, rather than ranking every sign-up
-- there is through v_event_signups: the evaluator reads this once per
-- requirement per member.
create view v_noshow_penalties with (security_invoker = true) as
  select s.id          as signup_id,
         s.event_id,
         s.member_id,
         e.academic_year_id,
         e.occurred_on,
         p.category_id,
         p.points,
         coalesce(e.ends_at, e.starts_at,
                  (e.occurred_on + 1)::timestamp at time zone 'America/New_York')
           + make_interval(days => p.grace_days) as applies_at,
         s.penalty_waived_at
  from event_signups s
  join event_noshow_penalties p on p.event_id = s.event_id
  join events e on e.id = s.event_id
  cross join lateral (
    select fn_signup_closes_at(null, e.starts_at, e.occurred_on) as cutoff,
           case when e.signup_capacity_frozen then e.signup_capacity_at_start
                else e.signup_capacity end as capacity
  ) at_start
  where s.member_id is not null
    and s.created_at < at_start.cutoff
    and s.confirmed_at is not null
    and s.confirmed_at <= at_start.cutoff
    and (s.status = 'confirmed'
         or (s.status = 'cancelled' and s.cancelled_by = 'self'
             and s.cancelled_at >= at_start.cutoff))
    and not exists (
      select 1 from attendance_records a
      where a.event_id = s.event_id
        and a.member_id = s.member_id
        and a.status in ('approved', 'pending')
    )
    and (at_start.capacity is null or (
      select count(*) from event_signups o
      where o.event_id = s.event_id
        and o.created_at < at_start.cutoff
        and (o.cancelled_at is null or o.cancelled_at >= at_start.cutoff)
        -- Dropped by the start: still unconfirmed when its window closed.
        and not (o.confirm_by is not null and o.confirm_by <= at_start.cutoff
                 and (o.confirmed_at is null or o.confirmed_at > at_start.cutoff))
        and (o.created_at, o.id) < (s.created_at, s.id)
    ) < at_start.capacity);

comment on view v_noshow_penalties is
  'Member sign-ups that held a confirmed, going spot at the start of an event with a no-show rule, and have no approved or pending attendance on it. Counts against the member once applies_at has passed and nobody waived it.';

-- ---------------------------------------------------------------------------
-- Every credit and every deduction, in one place
-- ---------------------------------------------------------------------------
create view v_member_credit with (security_invoker = true) as
  select member_id, academic_year_id, occurred_on, category_id, credit
  from v_attendance_credit
  union all
  select member_id, academic_year_id, occurred_on, category_id, -points
  from member_penalties
  where removed_at is null
  union all
  select member_id, academic_year_id, occurred_on, category_id, -points
  from v_noshow_penalties
  where penalty_waived_at is null
    and applies_at <= now();

comment on view v_member_credit is
  'Approved attendance credit plus penalties as negative credit. What totals and the Honorary rule are computed from.';

create or replace view v_member_category_totals with (security_invoker = true) as
  select member_id, academic_year_id, category_id, sum(credit) as total
  from v_member_credit
  group by member_id, academic_year_id, category_id;

revoke all on v_noshow_penalties, v_member_credit from public, anon, authenticated;
grant select on v_noshow_penalties, v_member_credit to authenticated, service_role;

-- The evaluator sums thresholds from the same place the totals come from.
do $migration$
declare
  definition text;
  target constant text := 'join v_attendance_credit vac';
begin
  definition := pg_get_functiondef('public.fn_member_requirement_status(uuid,uuid)'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'fn_member_requirement_status no longer reads v_attendance_credit';
  end if;
  execute replace(definition, target, 'join v_member_credit vac');
end
$migration$;

-- A merge carries manual penalties and sign-ups over with the attendance, so
-- a no-show penalty follows the person, and a sign-up whose attendance moved
-- is not left behind as a no-show. Where both rows have a non-cancelled
-- sign-up for the same event (one per member per event is a unique index),
-- the stronger one stays: confirmed, then still in line, then dropped (held
-- past confirm_by, v_event_signups' own test), and the kept member's own on a
-- tie. The other is cancelled as an officer would.
do $migration$
declare
  definition text;
  target constant text := 'delete from member_enrollments where member_id = p_from_id;';
  strength constant text := 'case when %1$s.status = ''confirmed'' then 2
              when %1$s.confirm_by is not null and %1$s.confirm_by <= now() then 0
              else 1 end';
begin
  definition := pg_get_functiondef('public.merge_members(uuid,uuid)'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'merge_members no longer clears enrollments where expected';
  end if;
  execute replace(definition, target, format(
    'update member_penalties set member_id = p_into_id where member_id = p_from_id;
  update event_signups f
  set status = ''cancelled'', cancelled_at = now(), cancelled_by = ''officer''
  where f.member_id = p_from_id and f.status <> ''cancelled''
    and exists (select 1 from event_signups k
                where k.event_id = f.event_id and k.member_id = p_into_id
                  and k.status <> ''cancelled''
                  and %s >= %s);
  update event_signups k
  set status = ''cancelled'', cancelled_at = now(), cancelled_by = ''officer''
  where k.member_id = p_into_id and k.status <> ''cancelled''
    and exists (select 1 from event_signups f
                where f.event_id = k.event_id and f.member_id = p_from_id
                  and f.status <> ''cancelled'');
  update event_signups set member_id = p_into_id where member_id = p_from_id;
  ', format(strength, 'k'), format(strength, 'f')) || target);
end
$migration$;

-- ---------------------------------------------------------------------------
-- The rule, in words
-- ---------------------------------------------------------------------------
create function fn_points_text(p_points numeric) returns text
language sql immutable set search_path = public, extensions, pg_temp
as $$ select trim_scale(p_points)::text $$;

-- 'No-show after confirming: −1 Clinical point', or null with no rule.
create function fn_noshow_penalty_text(p_event_id uuid) returns text
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select 'No-show after confirming: −' || fn_points_text(p.points) || ' ' || c.name
         || case when p.points = 1 then ' point' else ' points' end
  from event_noshow_penalties p
  join categories c on c.id = p.category_id
  where p.event_id = p_event_id
$$;

revoke all on function fn_points_text(numeric) from public, anon, authenticated;
revoke all on function fn_noshow_penalty_text(uuid) from public, anon, authenticated;

-- The rule as the public surfaces carry it.
create function fn_noshow_penalty_json(p_event_id uuid) returns jsonb
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select jsonb_build_object('points', p.points, 'category', c.name, 'grace_days', p.grace_days)
  from event_noshow_penalties p
  join categories c on c.id = p.category_id
  where p.event_id = p_event_id
$$;

revoke all on function fn_noshow_penalty_json(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Saving the rule with the event
-- ---------------------------------------------------------------------------
-- p_signup_form.noshow_penalty: null (or absent) turns it off, otherwise
-- { points, category_id, grace_days }. Applied in the same transaction and
-- revision as the rest of the form.
create function fn_apply_noshow_penalty(p_event_id uuid, p_form jsonb)
returns void
language plpgsql
volatile
set search_path = public, extensions, pg_temp
as $$
declare
  v_rule     jsonb := p_form -> 'noshow_penalty';
  v_points   numeric;
  v_category uuid;
  v_grace    int;
begin
  if v_rule is null or jsonb_typeof(v_rule) = 'null'
     or not coalesce((p_form ->> 'enabled')::boolean, false) then
    delete from event_noshow_penalties where event_id = p_event_id;
    return;
  end if;
  if jsonb_typeof(v_rule) <> 'object' then
    raise exception 'The no-show penalty is not valid.' using errcode = 'PDS03';
  end if;

  begin
    v_points   := (v_rule ->> 'points')::numeric;
    v_category := nullif(v_rule ->> 'category_id', '')::uuid;
    v_grace    := coalesce(nullif(v_rule ->> 'grace_days', '')::int, 2);
  exception when invalid_text_representation or numeric_value_out_of_range then
    raise exception 'The no-show penalty is not valid.' using errcode = 'PDS03';
  end;

  if v_points is null or v_points = 'NaN'::numeric or v_points <= 0 or v_points > 100 then
    raise exception 'Penalty points must be more than 0 and at most 100.' using errcode = 'PDS03';
  end if;
  if v_grace < 0 or v_grace > 30 then
    raise exception 'The penalty applies 0 to 30 days after the event.' using errcode = 'PDS03';
  end if;
  if v_category is null then
    raise exception 'Pick a category for the no-show penalty.' using errcode = 'PDS03';
  end if;
  -- A retired category is still allowed when the event already had it, so an
  -- old event saves again unchanged.
  if not exists (
    select 1 from categories c
    where c.id = v_category
      and (c.archived_at is null or exists (
        select 1 from event_noshow_penalties p
        where p.event_id = p_event_id and p.category_id = v_category))
  ) then
    raise exception 'That category is not available.' using errcode = 'PDS03';
  end if;

  insert into event_noshow_penalties (event_id, category_id, points, grace_days)
  values (p_event_id, v_category, v_points, v_grace)
  on conflict (event_id) do update
    set category_id = excluded.category_id,
        points = excluded.points,
        grace_days = excluded.grace_days;
end
$$;

revoke all on function fn_apply_noshow_penalty(uuid, jsonb) from public, anon, authenticated;

create or replace function save_event(
  p_event_id                uuid,
  p_academic_year_id        uuid,
  p_event                   jsonb,
  p_categories              jsonb default '[]'::jsonb,
  p_evidence                jsonb default null,
  p_expected_config_version bigint default null,
  p_create                  boolean default false,
  p_signup_form             jsonb default null
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_result  jsonb;
  v_replay  boolean;
begin
  perform fn_assert_officer();

  perform pg_advisory_xact_lock(
    hashtextextended('event-config:' || p_event_id::text, 724603)
  );
  v_replay := p_create and exists (select 1 from events where id = p_event_id);

  v_result := save_event_config(p_event_id, p_academic_year_id, p_event, p_categories,
                                p_evidence, p_expected_config_version, p_create);

  if p_signup_form is not null and not v_replay then
    perform fn_apply_signup_form(p_event_id, p_signup_form);
    perform fn_apply_noshow_penalty(p_event_id, p_signup_form);
    update events set config_version = (v_result ->> 'config_version')::bigint
    where id = p_event_id;
  end if;

  return v_result;
end
$$;

comment on function save_event(uuid, uuid, jsonb, jsonb, jsonb, bigint, boolean, jsonb) is
  'Officer only. save_event_config() plus the sign-up settings, questions and no-show penalty, atomically. A null p_signup_form leaves the form as it was.';

-- ---------------------------------------------------------------------------
-- Officer writes
-- ---------------------------------------------------------------------------
create function set_noshow_penalty_waived(p_signup_id uuid, p_waived boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_signup event_signups;
begin
  perform fn_assert_officer();

  update event_signups
  set penalty_waived_at = case when p_waived then coalesce(penalty_waived_at, now()) end,
      penalty_waived_by = case when p_waived then coalesce(penalty_waived_by, auth.uid()) end
  where id = p_signup_id
  returning * into v_signup;

  if v_signup.id is null then
    raise exception 'Unknown sign-up.' using errcode = 'PDS03';
  end if;

  perform fn_audit(case when p_waived then 'waive_noshow_penalty' else 'restore_noshow_penalty' end,
                   'event', v_signup.event_id,
                   jsonb_build_object('signup_id', v_signup.id, 'member_id', v_signup.member_id));
  return jsonb_build_object('id', v_signup.id, 'waived', v_signup.penalty_waived_at is not null);
end
$$;

revoke all on function set_noshow_penalty_waived(uuid, boolean) from public, anon;
grant execute on function set_noshow_penalty_waived(uuid, boolean) to authenticated;

comment on function set_noshow_penalty_waived(uuid, boolean) is
  'Officer only and audited. Waives, or restores, one sign-ups no-show penalty.';

create function add_member_penalty(
  p_member_id        uuid,
  p_academic_year_id uuid,
  p_category_id      uuid,
  p_points           numeric,
  p_reason           text
) returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_reason  text := btrim(coalesce(p_reason, ''));
  v_penalty member_penalties;
begin
  perform fn_assert_officer();

  if p_points is null or p_points = 'NaN'::numeric or p_points <= 0 or p_points > 100 then
    raise exception 'Penalty points must be more than 0 and at most 100.' using errcode = 'PDS03';
  end if;
  if v_reason = '' then
    raise exception 'A penalty needs a reason.' using errcode = 'PDS03';
  end if;
  if length(v_reason) > 300 then
    raise exception 'The reason is too long.' using errcode = 'PDS03';
  end if;
  if not exists (
    select 1 from members m
    where m.id = p_member_id and m.archived_at is null and m.merged_into_id is null
  ) then
    raise exception 'Unknown member.' using errcode = 'PDS03';
  end if;
  if not exists (select 1 from academic_years y where y.id = p_academic_year_id) then
    raise exception 'Unknown academic year.' using errcode = 'PDS03';
  end if;
  if not exists (select 1 from categories c where c.id = p_category_id and c.archived_at is null) then
    raise exception 'That category is not available.' using errcode = 'PDS03';
  end if;

  insert into member_penalties (member_id, academic_year_id, category_id, points, reason)
  values (p_member_id, p_academic_year_id, p_category_id, p_points, v_reason)
  returning * into v_penalty;

  perform fn_audit('add_member_penalty', 'member', p_member_id,
                   jsonb_build_object('penalty_id', v_penalty.id, 'points', p_points,
                                      'category_id', p_category_id));
  return to_jsonb(v_penalty);
end
$$;

revoke all on function add_member_penalty(uuid, uuid, uuid, numeric, text) from public, anon;
grant execute on function add_member_penalty(uuid, uuid, uuid, numeric, text) to authenticated;

comment on function add_member_penalty(uuid, uuid, uuid, numeric, text) is
  'Officer only and audited. Takes points from one category of a members year, with a reason the member sees.';

create function remove_member_penalty(p_penalty_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_penalty member_penalties;
begin
  perform fn_assert_officer();

  update member_penalties
  set removed_at = now(), removed_by = auth.uid()
  where id = p_penalty_id and removed_at is null
  returning * into v_penalty;

  if v_penalty.id is null then
    if not exists (select 1 from member_penalties where id = p_penalty_id) then
      raise exception 'Unknown penalty.' using errcode = 'PDS03';
    end if;
    return jsonb_build_object('id', p_penalty_id, 'removed', true);
  end if;

  perform fn_audit('remove_member_penalty', 'member', v_penalty.member_id,
                   jsonb_build_object('penalty_id', v_penalty.id));
  return jsonb_build_object('id', v_penalty.id, 'removed', true);
end
$$;

revoke all on function remove_member_penalty(uuid) from public, anon;
grant execute on function remove_member_penalty(uuid) to authenticated;

comment on function remove_member_penalty(uuid) is
  'Officer only and audited. Takes a manual penalty back. The row stays, stamped.';

-- ---------------------------------------------------------------------------
-- The portal
-- ---------------------------------------------------------------------------
-- A member's own applied penalties for the year, newest first: what was taken,
-- from which category, and why. A no-show names the event it came from.
create function fn_portal_penalties(p_member_id uuid, p_year uuid)
returns jsonb
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select coalesce(jsonb_agg(row_to_json(x)::jsonb order by x.applied_on desc, x.reason), '[]'::jsonb)
  from (
    select 'manual' as kind,
           mp.occurred_on as applied_on,
           mp.points,
           c.name as category,
           mp.reason,
           null::text as event_title,
           null::date as event_on
    from member_penalties mp
    join categories c on c.id = mp.category_id
    where mp.member_id = p_member_id
      and mp.academic_year_id = p_year
      and mp.removed_at is null
    union all
    select 'no_show',
           (np.applies_at at time zone 'America/New_York')::date,
           np.points,
           c.name,
           'No-show',
           e.title,
           e.occurred_on
    from v_noshow_penalties np
    join categories c on c.id = np.category_id
    join events e on e.id = np.event_id
    where np.member_id = p_member_id
      and np.academic_year_id = p_year
      and np.penalty_waived_at is null
      and np.applies_at <= now()
  ) x
$$;

revoke all on function fn_portal_penalties(uuid, uuid) from public, anon, authenticated;

do $migration$
declare
  definition text;
  target constant text := '''events'', v_events';
begin
  definition := pg_get_functiondef('public.portal_attendance(uuid)'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'portal_attendance no longer returns events where expected';
  end if;
  execute replace(definition, target,
    target || ',
    ''penalties'', fn_portal_penalties(v_member.id, v_year)');
end
$migration$;

comment on function portal_attendance(uuid) is
  'Public. One row per visible event of the current academic year, plus any already-past event this member has a live attendance record against regardless of its publish state, with actual times, member status, grouped category credit and an atomic public scorecard snapshot, and the members own applied penalties with their reasons. A future, unannounced event this member checked into stays hidden until its date passes, so an anonymous caller who only has a member id cannot read next weeks queued event off of it. No private member or review fields.';

-- The rule rides with the sign-up form on /events.
do $migration$
declare
  definition text;
  target constant text := '''categories'',   coalesce(categories.items, ''[]''::jsonb)';
begin
  definition := pg_get_functiondef('public.portal_events()'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'portal_events no longer returns categories where expected';
  end if;
  execute replace(definition, target,
    '''noshow_penalty'', case when e.signups_enabled then fn_noshow_penalty_json(e.id) end,
             ' || target);
end
$migration$;

-- And on the page the emailed link opens.
do $migration$
declare
  definition text;
  target constant text := '''past'',        e.occurred_on';
begin
  definition := pg_get_functiondef('public.fn_signup_view(uuid)'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'fn_signup_view no longer returns past where expected';
  end if;
  execute replace(definition, target,
    '''noshow_penalty'', fn_noshow_penalty_json(e.id),
      ' || target);
end
$migration$;

-- ---------------------------------------------------------------------------
-- The confirmation email
-- ---------------------------------------------------------------------------
-- {penalty} in the officer's subject or message, and a line beside the
-- Confirm button whether or not they used it.
create or replace function fn_signup_email_render(
  p_template   text,
  p_name       text,
  p_event      events,
  p_confirm_by timestamptz
) returns text
language sql
stable
set search_path = public, extensions, pg_temp
as $$
  select replace(replace(replace(replace(replace(replace(replace(p_template,
    '{name}', p_name),
    '{event}', p_event.title),
    '{date}', to_char(p_event.occurred_on, 'FMDay, FMMonth FMDD')),
    '{time}', case
                when p_event.starts_at is null then 'time TBA'
                else to_char(p_event.starts_at at time zone 'America/New_York', 'FMHH12:MI AM')
                     || ' to '
                     || to_char(p_event.ends_at at time zone 'America/New_York', 'FMHH12:MI AM')
              end),
    '{location}', coalesce(p_event.location, 'location TBA')),
    '{confirm_by}', to_char(p_confirm_by at time zone 'America/New_York', 'FMDay, FMMonth FMDD, FMHH12:MI AM')),
    '{penalty}', coalesce(fn_noshow_penalty_text(p_event.id), ''))
$$;

-- The line is fixed when the email is first claimed, like the subject and
-- message: a reclaim resends the same bytes under the same Idempotency-Key.
alter table signup_deliveries add column notice text;

create function fn_signup_delivery_notice() returns trigger
language plpgsql
set search_path = public, extensions, pg_temp
as $$
begin
  new.notice := fn_noshow_penalty_text((select s.event_id from event_signups s where s.id = new.signup_id));
  return new;
end
$$;

revoke all on function fn_signup_delivery_notice() from public, anon, authenticated;

create trigger signup_deliveries_notice
  before insert on signup_deliveries
  for each row execute function fn_signup_delivery_notice();

do $migration$
declare
  definition text;
  target constant text := '''body'',        v_delivery.body';
begin
  definition := pg_get_functiondef('public.signup_due_emails(integer)'::regprocedure);
  if strpos(definition, target) = 0 then
    raise exception 'signup_due_emails no longer returns body where expected';
  end if;
  execute replace(definition, target, target || ',
      ''notice'',      v_delivery.notice');
end
$migration$;

commit;
