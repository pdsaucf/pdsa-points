# Penalties

Points taken off a member, in two kinds. Migration 32 (`20261128100000_penalties.sql`).

Both kinds come out of one category the officer picks, and both count wherever credit
counts: category totals, the point total and the Honorary rule all read
`v_member_credit`, which is approved attendance credit plus every penalty as negative
credit. A member sitting exactly on a threshold falls off it.

## No-show penalties, on the event

On the event form, under **Sign-ups**, an event with a sign-up form can carry a rule:

- **Deduct points from confirmed no-shows**, on or off
- **Points**, more than 0 and at most 100
- **From**, the category the points come out of
- **Applies after (days)**, 0 to 30, default 2

The rule lives in `event_noshow_penalties`, one row per event, saved with the form by
`save_event()` in the same transaction and revision. Turning the form off turns the rule
off. The category reference is `on delete restrict` like every other one (invariant 4),
and it is a table of its own rather than a column on `events` (invariant 5).

### Who owes it

`v_noshow_penalties` is computed, like a drop. Nothing runs to apply a penalty. Everything
is judged as of the start of the event (`starts_at`, or the end of the day with no time),
so nothing done afterwards moves anybody into or out of one. A member owes it when:

- the sign-up is a member's (guests have no points), was made before the start, and was
  confirmed by the start
- it held a going spot at the start: counting only the sign-ups ahead that were live then,
  against the spots the event had then (the first change to spots after the start keeps
  the old figure in `events.signup_capacity_at_start`). A confirmed sign-up still on the
  waitlist owes nothing
- it is still confirmed, or the member cancelled it themselves after the start. An officer
  removing it is an officer excusing it
- the member has no approved or pending attendance on the event (a declined check-in
  does not count as coming)

It counts from `applies_at`, the end of the event plus the grace period. Before that the
officer's sheet shows `Applies Nov 27` and nothing is taken. Attendance approved late, or
a check-in still in review, takes it away at the next read. An officer can **Waive** one
from the event's sheet or the member's screen, and **Restore** it; both are audited
(`set_noshow_penalty_waived()`).

The grace period exists so the officer can enter and approve attendance after the event
before anybody who came is shown a penalty.

## Manual penalties, on the member

On a member's screen, **Add penalty**: points, the category, and a reason. The reason is
shown to the member on their portal, and the dialog says so. Any officer may add or
remove one, not only the Secretary roles (`add_member_penalty()`,
`remove_member_penalty()`, both audited). Removing stamps the row and keeps it. A merge
carries manual penalties to the member kept.

The member's record log lists penalties beside attendance, with a **Penalties** filter.

## What members see

The rule is shown before anybody confirms, built from the officer's setting
(`No-show after confirming: −1 Clinical Workshops point`):

- on the `/events` card and above the sign-up form (`portal_events().noshow_penalty`)
- in the confirmation email, right above Confirm spot, and wherever the officer puts the
  `{penalty}` placeholder in the subject or message. The line is fixed when the email is
  first claimed (`signup_deliveries.notice`), so a resend is the same bytes
- on the page the emailed link opens (`portal_signup().event.noshow_penalty`)

On the portal, `portal_attendance().penalties` lists the member's own applied penalties
for the year: when, how many points, from which category, and the reason (`No-show` and
the event for an automatic one). Waived, removed and not-yet-applied penalties are not
listed. This widens invariant 9 on purpose: a manual penalty's reason is written by an
officer for the member to read.

## Surfaces

| Function or view | Who | What |
| --- | --- | --- |
| `v_noshow_penalties`, `v_member_credit` | staff | security invoker |
| `save_event()` | officer | `p_signup_form.noshow_penalty`: `{ points, category_id, grace_days }` or null |
| `set_noshow_penalty_waived()` | officer | waive or restore one sign-up's penalty |
| `add_member_penalty()`, `remove_member_penalty()` | officer | |
| `portal_events()`, `portal_signup()` | anon | the rule: points, category name, grace days |
| `portal_attendance()` | anon | the member's own applied penalties with reasons |
| `signup_due_emails()` | service_role | adds `notice` beside the subject and body |

## Merges

`merge_members()` moves manual penalties and sign-ups to the member kept, with the
attendance, so a no-show penalty follows the person and a sign-up whose attendance moved
is not left behind as a no-show. Where both had a live sign-up for the same event, the
confirmed one (or the kept member's own) stays and the other is cancelled as an officer
would.
