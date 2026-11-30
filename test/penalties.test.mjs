// Penalties: docs/11-penalties.md.
//
// Properties this suite exists to catch:
//
//   A PENALTY COUNTS WHEREVER CREDIT COUNTS. Category totals, the point total
//   and the Honorary rule all read v_member_credit, so a member sitting
//   exactly on a threshold falls off it.
//
//   A NO-SHOW PENALTY IS COMPUTED. Confirmed, going, and no approved or
//   pending attendance, once the grace period after the event has passed.
//   Attendance added late, or a waiver, takes it away with no other write.
//
//   ANY OFFICER, NOBODY ELSE. Manual penalties and waivers are officer RPCs,
//   audited; anon reaches none of it.
//
//   THE RULE IS SHOWN BEFORE ANYBODY CONFIRMS. portal_events(), the confirm
//   page and the email carry it; the portal shows a member their own.

import test from 'node:test';
import assert from 'node:assert/strict';

import { freshDb } from './helpers/db.mjs';
import { loadFixture, MEMBERS, USERS, YEAR_2026 } from './helpers/fixture.mjs';

let db;

const PLAIN_OFFICER = '99999999-0000-4000-a000-0000000000c1';
const PAST = '22222222-0000-4000-a000-00000000c101';
const SOON = '22222222-0000-4000-a000-00000000c102';
const CLINICAL = `(select id from categories where slug = 'clinical-workshops')`;

const anonError = (sql, params = []) => db.withRole('anon', null, () => db.expectError(sql, params));
const anon = (sql, params = []) => db.withRole('anon', null, () => db.val(sql, params));
const officer = (sql, params = []) => db.withRole('authenticated', PLAIN_OFFICER, () => db.val(sql, params));
const viewerError = (sql, params = []) =>
  db.withRole('authenticated', USERS.viewer, () => db.expectError(sql, params));

const clinicalId = () => db.val(`select ${CLINICAL}`);

async function clinicalTotal(member) {
  return Number(await db.val(
    `select coalesce(sum(total), 0) from v_member_category_totals
     where member_id = $1 and academic_year_id = $2 and category_id = ${CLINICAL}`,
    [member, YEAR_2026],
  ));
}

const status = (member) => db.withRole('authenticated', USERS.officer, () => db.q(
  `select point_total, is_honorary from v_member_status where member_id = $1 and academic_year_id = $2`,
  [member, YEAR_2026],
)).then((rows) => rows[0]);

/** A past event, 3 days ago, with the rule at 1 clinical point and the given grace. */
async function pastEvent(id, { grace = 2, capacity = null, daysAgo = 3 } = {}) {
  await db.exec(`
    insert into events (id, academic_year_id, title, occurred_on, starts_at, ends_at, checkin_token,
                        is_published, signups_enabled, signup_capacity)
    values ('${id}', '${YEAR_2026}', 'Suture Workshop', current_date - ${daysAgo},
            (current_date - ${daysAgo} + time '18:00') at time zone 'America/New_York',
            (current_date - ${daysAgo} + time '20:00') at time zone 'America/New_York',
            'tok-${id.slice(-4)}', true, true, ${capacity ?? 'null'});
    insert into event_categories (event_id, category_id, credit_mode, fixed_credit)
    values ('${id}', ${CLINICAL}, 'fixed', 1);
    insert into event_noshow_penalties (event_id, category_id, points, grace_days)
    values ('${id}', ${CLINICAL}, 1, ${grace});
  `);
}

let signupSeq = 0;
/** Signed up (and confirmed) ten days back, well before any test event starts. */
async function signup(eventId, member, { status = 'confirmed', minutesAgo = 600 } = {}) {
  signupSeq += 1;
  return db.val(`
    insert into event_signups (event_id, member_id, name, email, status, confirmed_at, created_at)
    values ($1, $2, 'Signup ${signupSeq}', 'p${signupSeq}@example.test', $3,
            case when $3 = 'confirmed' then now() - interval '10 days' - make_interval(mins => $4) end,
            now() - interval '10 days' - make_interval(mins => $4))
    returning id`, [eventId, member, status, minutesAgo]);
}

async function attend(eventId, member, status) {
  await db.exec(`
    insert into attendance_records (event_id, member_id, status, source, reviewed_at, reviewed_by)
    values ('${eventId}', '${member}', '${status}', 'officer_entry',
            ${status === 'pending' ? 'null' : 'now()'}, ${status === 'pending' ? 'null' : `'${USERS.officer}'`})`);
}

async function cleanup(eventId) {
  await db.exec(`
    delete from attendance_records where event_id = '${eventId}';
    delete from event_signups where event_id = '${eventId}';
    delete from event_categories where event_id = '${eventId}';
    delete from events where id = '${eventId}';`);
}

test.before(async () => {
  db = await freshDb();
  await loadFixture(db);
  await db.exec(`
    insert into auth.users (id, email) values ('${PLAIN_OFFICER}', 'director@example.test');
    insert into auth.identities (user_id, provider, provider_id, identity_data) values
      ('${PLAIN_OFFICER}', 'google', 'penalty-officer-sub',
       '{"email":"director@example.test","email_verified":true}');
    insert into leadership_access (email, role, user_id, google_subject, bound_at) values
      ('director@example.test', 'officer', '${PLAIN_OFFICER}', 'penalty-officer-sub', now());
    insert into profiles (user_id, role) values ('${PLAIN_OFFICER}', 'officer');
  `);
  await db.asOwner();
});

test.after(async () => {
  await db?.close();
});

// ---------------------------------------------------------------------------
// Manual penalties
// ---------------------------------------------------------------------------

test('a manual penalty takes points from a category, the total and the Honorary verdict', async () => {
  const before = await status(MEMBERS.cressida);
  assert.equal(before.is_honorary, true);
  const clinicalBefore = await clinicalTotal(MEMBERS.cressida);

  const penalty = await officer(`select add_member_penalty($1, $2, ${CLINICAL}, 1, '  Late to Suture Workshop ')`,
    [MEMBERS.cressida, YEAR_2026]);
  assert.equal(penalty.reason, 'Late to Suture Workshop');
  await db.asOwner();

  assert.equal(await clinicalTotal(MEMBERS.cressida), clinicalBefore - 1);
  const after = await status(MEMBERS.cressida);
  assert.equal(Number(after.point_total), Number(before.point_total) - 1);
  assert.equal(after.is_honorary, false, 'Cressida sits exactly on Clinical, so -1 fails her');

  const audited = await db.val(`select count(*)::int from audit_log where action = 'add_member_penalty'`);
  assert.equal(audited, 1);

  await officer(`select remove_member_penalty($1)`, [penalty.id]);
  await db.asOwner();
  assert.equal(await clinicalTotal(MEMBERS.cressida), clinicalBefore);
  assert.equal((await status(MEMBERS.cressida)).is_honorary, true);
  assert.ok(await db.val(`select removed_at is not null from member_penalties where id = $1`, [penalty.id]),
    'a removed penalty keeps its row');
});

test('a manual penalty needs positive points, a reason and a live category', async () => {
  const add = (points, reason) =>
    db.withRole('authenticated', PLAIN_OFFICER, () => db.expectError(
      `select add_member_penalty($1, $2, ${CLINICAL}, $3, $4)`, [MEMBERS.ada, YEAR_2026, points, reason]));
  assert.match((await add(0, 'x')).message, /more than 0/);
  assert.match((await add(-1, 'x')).message, /more than 0/);
  assert.match((await add('NaN', 'x')).message, /more than 0/);
  assert.match((await add(1, '   ')).message, /needs a reason/);
  await db.asOwner();
});

test('anon and a viewer cannot add, remove or waive', async () => {
  const cat = await clinicalId();
  for (const [sql, params] of [
    ['select add_member_penalty($1, $2, $3, 1, $4)', [MEMBERS.ada, YEAR_2026, cat, 'x']],
    ['select remove_member_penalty($1)', ['00000000-0000-4000-a000-000000000000']],
    ['select set_noshow_penalty_waived($1, true)', ['00000000-0000-4000-a000-000000000000']],
  ]) {
    const asAnon = await anonError(sql, params);
    assert.match(asAnon.message, /permission denied/);
    const asViewer = await viewerError(sql, params);
    assert.ok(asViewer, `${sql} ran for a viewer`);
  }
  await db.asOwner();
  const fromAnon = await anonError(`select * from member_penalties`);
  assert.match(fromAnon.message, /permission denied/);
  await db.asOwner();
});

// ---------------------------------------------------------------------------
// No-show penalties
// ---------------------------------------------------------------------------

test('a confirmed no-show loses the points once the grace period has passed', async () => {
  await pastEvent(PAST, { grace: 2 });
  const before = await clinicalTotal(MEMBERS.dorian);
  await signup(PAST, MEMBERS.dorian);
  assert.equal(await clinicalTotal(MEMBERS.dorian), before - 1);

  // Still inside the grace period: shown as coming, counts for nothing.
  await db.exec(`update event_noshow_penalties set grace_days = 10 where event_id = '${PAST}'`);
  assert.equal(await clinicalTotal(MEMBERS.dorian), before);
  assert.equal(await db.val(`select count(*)::int from v_noshow_penalties where event_id = $1`, [PAST]), 1);
  await cleanup(PAST);
});

test('approved or pending attendance clears it, declined attendance does not', async () => {
  await pastEvent(PAST);
  for (const [attendance, expected] of [['approved', 0], ['pending', 0], ['rejected', 1]]) {
    await db.exec(`delete from attendance_records where event_id = '${PAST}';
                   delete from event_signups where event_id = '${PAST}';`);
    await signup(PAST, MEMBERS.dorian);
    await attend(PAST, MEMBERS.dorian, attendance);
    const owed = await db.val(
      `select count(*)::int from v_member_credit where member_id = $1 and credit < 0`, [MEMBERS.dorian]);
    assert.equal(owed, expected, `attendance ${attendance}`);
  }
  await cleanup(PAST);
});

test('held, cancelled, waitlisted and guest sign-ups owe nothing', async () => {
  await pastEvent(PAST, { capacity: 1 });
  await signup(PAST, MEMBERS.ada, { minutesAgo: 900 });           // going, confirmed: owes
  await signup(PAST, MEMBERS.barnaby, { minutesAgo: 800 });       // waitlist 1, confirmed
  await signup(PAST, MEMBERS.fergus, { status: 'held', minutesAgo: 700 });
  await db.exec(`
    insert into event_signups (event_id, name, email, status, confirmed_at, created_at)
    values ('${PAST}', 'A Guest', 'guest@example.test', 'confirmed', now() - interval '9 days', now() - interval '9 days');
    insert into event_signups (event_id, member_id, name, email, status, confirmed_at, cancelled_at, cancelled_by, created_at)
    values ('${PAST}', '${MEMBERS.greta}', 'Greta', 'g@example.test', 'cancelled', now() - interval '9 days',
            now() - interval '8 days', 'self', now() - interval '9 days');`);

  const owing = (await db.q(`select member_id from v_noshow_penalties where event_id = $1`, [PAST]))
    .map((row) => row.member_id);
  assert.deepEqual(owing, [MEMBERS.ada]);
  await cleanup(PAST);
});

test('an officer can waive a no-show penalty and restore it', async () => {
  await pastEvent(PAST);
  const before = await clinicalTotal(MEMBERS.dorian);
  const id = await signup(PAST, MEMBERS.dorian);
  assert.equal(await clinicalTotal(MEMBERS.dorian), before - 1);

  const waived = await officer(`select set_noshow_penalty_waived($1, true)`, [id]);
  assert.equal(waived.waived, true);
  await db.asOwner();
  assert.equal(await clinicalTotal(MEMBERS.dorian), before);

  await officer(`select set_noshow_penalty_waived($1, false)`, [id]);
  await db.asOwner();
  assert.equal(await clinicalTotal(MEMBERS.dorian), before - 1);
  assert.equal(await db.val(
    `select count(*)::int from audit_log where action in ('waive_noshow_penalty', 'restore_noshow_penalty')`), 2);
  await cleanup(PAST);
});

// ---------------------------------------------------------------------------
// Saving the rule
// ---------------------------------------------------------------------------

test('save_event writes, changes and clears the rule with the form', async () => {
  await db.exec(`
    insert into events (id, academic_year_id, title, occurred_on, starts_at, ends_at, checkin_token, is_published)
    values ('${SOON}', '${YEAR_2026}', 'Implant Workshop', current_date + 6,
            (current_date + 6 + time '18:00') at time zone 'America/New_York',
            (current_date + 6 + time '20:00') at time zone 'America/New_York', 'tok-c102', true)`);
  const cat = await clinicalId();
  const save = async (rule, enabled = true) => {
    const version = await db.val(`select config_version from events where id = $1`, [SOON]);
    const result = await officer(`select save_event($1,$2,$3,'[]'::jsonb,null,$4,false,$5)`, [
      SOON, YEAR_2026,
      { title: 'Implant Workshop', occurred_on: await db.val(`select (current_date + 6)::text`) },
      version, { enabled, email_days_before: 3, email_time: '09:00', confirm_hours: 24, questions: [], noshow_penalty: rule },
    ]);
    await db.asOwner();
    return result;
  };

  await save({ points: 1, category_id: cat, grace_days: 2 });
  assert.deepEqual(await db.q(`select points::text, grace_days from event_noshow_penalties where event_id = $1`, [SOON]),
    [{ points: '1', grace_days: 2 }]);

  await save({ points: 0.5, category_id: cat, grace_days: 0 });
  assert.equal(await db.val(`select points::text from event_noshow_penalties where event_id = $1`, [SOON]), '0.5');

  const bad = await db.withRole('authenticated', PLAIN_OFFICER, async () => {
    const version = await db.val(`select config_version from events where id = $1`, [SOON]);
    return db.expectError(`select save_event($1,$2,$3,'[]'::jsonb,null,$4,false,$5)`, [
      SOON, YEAR_2026, { title: 'Implant Workshop', occurred_on: await db.val(`select (current_date + 6)::text`) },
      version, { enabled: true, questions: [], noshow_penalty: { points: 0, category_id: cat } },
    ]);
  });
  assert.match(bad.message, /more than 0/);
  await db.asOwner();

  await save(null);
  assert.equal(await db.val(`select count(*)::int from event_noshow_penalties where event_id = $1`, [SOON]), 0);

  // Turning the form off turns the rule off with it.
  await save({ points: 1, category_id: cat, grace_days: 2 }, false);
  assert.equal(await db.val(`select count(*)::int from event_noshow_penalties where event_id = $1`, [SOON]), 0);
});

// ---------------------------------------------------------------------------
// What members see
// ---------------------------------------------------------------------------

test('the rule is on portal_events, the confirm page and the email', async () => {
  await db.exec(`
    update events set signups_enabled = true, signup_email_days_before = 30,
                      signup_email_body = '{name}: {penalty}'
    where id = '${SOON}';
    insert into event_noshow_penalties (event_id, category_id, points, grace_days)
    values ('${SOON}', ${CLINICAL}, 1, 2)
    on conflict (event_id) do update set points = 1;`);

  const events = await anon(`select portal_events()`);
  const event = events.events.find((row) => row.id === SOON);
  assert.equal(Number(event.noshow_penalty.points), 1);
  assert.equal(event.noshow_penalty.category, 'Clinical Workshops');
  await db.asOwner();

  const id = await signup(SOON, MEMBERS.dorian, { status: 'held', minutesAgo: 5 });
  await db.exec(`update members set email = 'dorian@example.test' where id = '${MEMBERS.dorian}'`);
  const due = await db.withRole('service_role', null, () => db.val(`select signup_due_emails()`));
  await db.asOwner();
  const mine = due.find((row) => row.signup_id === id);
  assert.equal(mine.notice, 'No-show after confirming: −1 Clinical Workshops point');
  assert.equal(mine.body, 'Signup ' + signupSeq + ': No-show after confirming: −1 Clinical Workshops point');

  const page = await anon(`select portal_signup($1)`, [mine.token]);
  assert.equal(page.event.noshow_penalty.category, 'Clinical Workshops');
  await db.asOwner();

  await db.exec(`
    delete from signup_deliveries where signup_id = '${id}';
    delete from event_signups where event_id = '${SOON}';
    delete from event_noshow_penalties where event_id = '${SOON}';`);
});

test('the portal lists a member their own applied penalties with reasons', async () => {
  await pastEvent(PAST);
  await signup(PAST, MEMBERS.dorian);
  const manual = await officer(`select add_member_penalty($1, $2, ${CLINICAL}, 2, 'Left early')`,
    [MEMBERS.dorian, YEAR_2026]);
  await db.asOwner();

  const card = await anon(`select portal_attendance($1)`, [MEMBERS.dorian]);
  await db.asOwner();
  const rows = card.penalties.map((row) => [row.kind, Number(row.points), row.reason, row.event_title]);
  assert.deepEqual(rows.sort(), [
    ['manual', 2, 'Left early', null],
    ['no_show', 1, 'No-show', 'Suture Workshop'],
  ]);

  const other = await anon(`select portal_attendance($1)`, [MEMBERS.ada]);
  await db.asOwner();
  assert.deepEqual(other.penalties, []);

  await officer(`select remove_member_penalty($1)`, [manual.id]);
  await db.asOwner();
  await cleanup(PAST);
});

test('a merge carries manual penalties to the member kept', async () => {
  const penalty = await officer(`select add_member_penalty($1, $2, ${CLINICAL}, 1, 'Dup penalty')`,
    [MEMBERS.jasper, YEAR_2026]);
  await db.asOwner();
  await db.withRole('authenticated', USERS.officer, () =>
    db.val(`select merge_members($1, $2)`, [MEMBERS.jasper, MEMBERS.hamish]));
  await db.asOwner();
  assert.equal(await db.val(`select member_id from member_penalties where id = $1`, [penalty.id]), MEMBERS.hamish);
});

// ---------------------------------------------------------------------------
// Judged as of the start, never as of now
// ---------------------------------------------------------------------------

const owing = async (eventId) =>
  (await db.q(`select member_id from v_noshow_penalties where event_id = $1 order by member_id`, [eventId]))
    .map((row) => row.member_id);

test('cancelling your own sign-up after the start does not escape the penalty', async () => {
  await pastEvent(PAST);
  const mine = await signup(PAST, MEMBERS.dorian);
  const excused = await signup(PAST, MEMBERS.fergus);
  await db.exec(`
    update event_signups set status = 'cancelled', cancelled_at = now(), cancelled_by = 'self' where id = '${mine}';
    update event_signups set status = 'cancelled', cancelled_at = now(), cancelled_by = 'officer' where id = '${excused}';`);
  assert.deepEqual(await owing(PAST), [MEMBERS.dorian], 'an officer removal excuses, a self-cancel after the start does not');
  await cleanup(PAST);
});

test('a removal or a capacity change after the event moves nobody into a penalty', async () => {
  await pastEvent(PAST, { capacity: 1 });
  const first = await signup(PAST, MEMBERS.ada, { minutesAgo: 900 });
  await signup(PAST, MEMBERS.barnaby, { minutesAgo: 800 }); // confirmed, waitlisted at the start
  assert.deepEqual(await owing(PAST), [MEMBERS.ada]);

  await db.exec(`update event_signups set status = 'cancelled', cancelled_at = now(), cancelled_by = 'officer' where id = '${first}'`);
  assert.deepEqual(await owing(PAST), [], 'removing the going sign-up promoted the waitlist into a penalty');

  await db.exec(`update events set signup_capacity = 5 where id = '${PAST}'`);
  assert.deepEqual(await owing(PAST), [], 'raising spots after the event promoted the waitlist into a penalty');
  assert.equal(await db.val(`select signup_capacity_at_start from events where id = $1`, [PAST]), 1);
  await cleanup(PAST);
});

test('a sign-up added after the start, or confirmed after it, owes nothing', async () => {
  await pastEvent(PAST);
  await db.exec(`
    insert into event_signups (event_id, member_id, name, status, confirmed_at, created_at, added_by_officer)
    values ('${PAST}', '${MEMBERS.dorian}', 'Dorian', 'confirmed', now(), now(), true)`);
  assert.deepEqual(await owing(PAST), []);
  await cleanup(PAST);
});

test('a merge carries a no-show penalty to the member kept', async () => {
  await pastEvent(PAST);
  // Greta's own Clinical credit moves with her attendance, so the kept total
  // is both members' credit, less the penalty.
  const before = (await clinicalTotal(MEMBERS.edda)) + (await clinicalTotal(MEMBERS.greta));
  await signup(PAST, MEMBERS.greta);
  await db.withRole('authenticated', USERS.officer, () =>
    db.val(`select merge_members($1, $2)`, [MEMBERS.greta, MEMBERS.edda]));
  await db.asOwner();
  assert.deepEqual(await owing(PAST), [MEMBERS.edda]);
  assert.equal(await clinicalTotal(MEMBERS.edda), before - 1);
  await cleanup(PAST);
});

test('a merge keeps the stronger of two sign-ups for one event, in either direction', async () => {
  await db.exec(`
    insert into events (id, academic_year_id, title, occurred_on, checkin_token, is_published, signups_enabled)
    values ('${SOON}', '${YEAR_2026}', 'Merge Clinic', current_date + 6, 'tok-c102', true, true)
    on conflict (id) do nothing;
    delete from event_signups where event_id = '${SOON}';`);
  const add = (member, live) => db.val(`
    insert into event_signups (event_id, member_id, name, email, status, token_hash, emailed_at, confirm_by, created_at)
    values ($1, $2, 'S', $3, 'held', gen_random_bytes(32), now() - interval '1 day',
            now() + make_interval(hours => $4), now() - interval '2 days')
    returning id`, [SOON, member, `${member}@example.test`, live ? 12 : -1]);
  const stateOf = (id) => db.val(`select status from event_signups where id = $1`, [id]);

  // The kept member's sign-up has dropped; the merged one is still in line.
  const keptDropped = await add(MEMBERS.cressida, false);
  const fromLive = await add(MEMBERS.fergus, true);
  await db.withRole('authenticated', USERS.officer, () =>
    db.val(`select merge_members($1, $2)`, [MEMBERS.fergus, MEMBERS.cressida]));
  await db.asOwner();
  assert.equal(await stateOf(fromLive), 'held', 'the live sign-up was cancelled');
  assert.equal(await stateOf(keptDropped), 'cancelled');
  assert.equal(await db.val(`select member_id from event_signups where id = $1`, [fromLive]), MEMBERS.cressida);

  // And the other way round: the kept member is in line, the merged one dropped.
  const keptLive = await add(MEMBERS.ada, true);
  const fromDropped = await add(MEMBERS.barnaby, false);
  await db.withRole('authenticated', USERS.officer, () =>
    db.val(`select merge_members($1, $2)`, [MEMBERS.barnaby, MEMBERS.ada]));
  await db.asOwner();
  assert.equal(await stateOf(keptLive), 'held');
  assert.equal(await stateOf(fromDropped), 'cancelled');
});
