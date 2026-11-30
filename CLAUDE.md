# PDSA Points System

Replacing PDSA UCF's Google Sheets point tracking with a static frontend on
GitHub Pages (points.pdsaucf.com) backed by Supabase.

Design docs, signed off before implementation:

- [docs/00-spreadsheet-findings.md](docs/00-spreadsheet-findings.md) - what the real
  spreadsheet does, verified against all 355 member rows
- [docs/01-data-model.md](docs/01-data-model.md) - tables, views, RLS, RPCs
- [docs/02-storage.md](docs/02-storage.md) - photo storage decision
- [docs/03-admin-ui.md](docs/03-admin-ui.md) - officer screens and build phasing
- [docs/04-member-ui.md](docs/04-member-ui.md) - member portal
- [docs/05-events-page.md](docs/05-events-page.md) - the public events page, the Monday
  drop, and why the release is computed rather than scheduled
- [docs/06-officer-passcode.md](docs/06-officer-passcode.md) - how officers sign in, and
  why the passcode is checked by the server rather than by the page
- [docs/07-officer-roles.md](docs/07-officer-roles.md) - Secretary, Secretary Director and Officer permissions
- [docs/08-leadership-access.md](docs/08-leadership-access.md) - approved Google leadership
  access, shared-admin fallback and deployment setup
- [docs/09-event-signups.md](docs/09-event-signups.md) - sign-up forms, the scheduled
  confirmation email, waitlists and drops, and the officer's sheet
- [docs/10-google-calendar.md](docs/10-google-calendar.md) - posting live events to the
  Member Calendar, and handing the connection to the next board
- [docs/11-penalties.md](docs/11-penalties.md) - no-show penalties computed from sign-ups,
  manual penalties, and where members see the rule

## House rules

These are not stylistic preferences, they are requirements. Check them in review.

### No em dashes

**Never use an em dash (U+2014) anywhere in this project.** Not in UI copy, button
labels, empty states, error messages, email templates, seed data, code comments, commit
messages, or documentation. Use a colon, a comma, parentheses, or a second sentence.

Reviewers, this must return nothing. It matches the UTF-8 bytes for U+2014, so the
check itself contains no em dash and works in bash and zsh alike:

```bash
grep -rn $'\xe2\x80\x94' . --exclude-dir=.git --exclude-dir=node_modules
```

Do not substitute `printf '\u2014'`; it is not portable, and when it fails it expands to
an empty pattern that matches every line, which reads as a catastrophic failure rather
than a clean pass.

### No middle dots

**Never use a middle dot (U+00B7) as a separator** in UI copy, metadata lines, counts,
labels or footers. A `·` between facts is a hallmark of AI-generated interfaces. Join
facts in running text with a comma, use a sentence break where a comma reads badly, and
where two facts sit side by side as layout, separate them with spacing or a thin CSS rule
between elements rather than a glyph. The one exception is code that strips bullets from
pasted input (`web/src/name-parser.js`).

### No all-caps

**Never render UI text in all capitals.** Not headings, labels, buttons, badges, ribbons,
eyebrows, table headers or section titles. No `text-transform: uppercase`, no
`font-variant-caps: all-small-caps` (or small, petite or all-petite caps), and no copy
typed in capitals for emphasis (`NEW`, `SIGN UP`). Write sentence case and carry the
emphasis with weight, size or color. Acronyms and proper names keep their own capitals
(`PDSA`, `UCF`, `CSV`, `QR`). `scripts/check_ui_copy.mjs` rejects the caps styles in
`web/`; a line that needs one anyway takes a `copy-ok` comment.

### Public Sans, self-hosted

**Public Sans is the typeface throughout**, for the admin UI, the check-in page and the
member portal. Not Inter: Inter is the reflexive default for AI-generated interfaces to
the point of being a tell, and Public Sans (the U.S. federal government's open-source
system typeface) reads as plain civic software instead. Self-host the woff2 files from
the repo with `font-display: swap`. Do not link Google Fonts or any CDN: the site is
static and must carry no external font dependency.

```css
font-family: 'Public Sans', ui-sans-serif, system-ui, sans-serif;
```

Use `font-variant-numeric: tabular-nums` wherever digits line up in columns, which is
most of this product.

### UI copy style

**Never imitate Claude or chatbot prose in UI copy. This should sound like software,
not like an assistant explaining itself.**

Before adding or changing any user-facing text, apply this test:

> Does the user need this sentence to understand the state or make the next decision?

If not, cut it. When uncertain, default to less copy.

Default is no explanatory prose at all. A heading, a button, and metadata should
carry the screen on their own. Add a helper line only for a fact the interface
cannot otherwise convey (a hidden constraint, a reason a state looks ambiguous),
and prefer deleting a line over shortening it.

Order information as: **what happened**, then **why it was flagged** only if the reason
is not obvious, then **what to do**. Then stop.

**Structure**

- Headings name the state or issue. They are not sentences about a person.
  Write `Duplicate photo`, not `Marcus Bell sent the same photo as another event`.
- Names, event titles, dates and times go in metadata or subtext, not inside the
  heading: `Marcus Bell, Aug 10 Soap Carving, 3:10 PM`.
- Descriptions are one clause, ideally under 15 words. Omit them entirely when the
  heading and metadata already say it.
- Buttons are 1 to 3 words.
- Never repeat information already visible elsewhere in the same component.
- Never add prose to make a card feel more complete.

**Do not**

- Narrate application logic, or explain what a button obviously does.
- Speculate about why somebody did something unless it changes the decision.
- Chain causes with "so", "therefore", "rather than", "which means".
- Use several sentences where a status line works.
- Sound conversational, apologetic or legalistic.

**No pronouncements**

A clipped fragment closed with a period (`Everything.`, `Nobody has checked in yet.`,
`Upcoming published events. No sign-in.`) reads as an assistant passing judgment,
and it is a hallmark of AI-generated interfaces. UI copy is written as labels.

- No closing period on any UI string: headings, labels, empty states, descriptions,
  helper lines, toasts, errors and screen reader announcements.
- One clause per string, never two sentences. Where two facts are needed, split
  them into heading and body, or join them with a comma.
- Empty states name what is absent (`No check-ins`), not who has failed to act.
  Never open copy with `Nobody`, `Nothing`, `Everything` or `Everyone`.
- Label the state rather than addressing the reader: `Already checked in`, not
  `You are already checked in`.
- Server messages lose their closing period in `RpcError` (`web/src/errors.js`), so
  a Postgres `raise exception` message may keep its own punctuation.

`scripts/check_ui_copy.mjs` enforces the period, sentence and opener rules over
`web/`, and runs in `npm test`, `npm run check` and `web/`'s `npm run check`. A
literal that is not copy takes a `copy-ok` comment on its line; a document written
by the club (the Honorary FAQ) sits between `<!-- copy-ok:start -->` and
`<!-- copy-ok:end -->`. The privacy policy and terms of use are documents and are
not checked.

**Established terms, used consistently**

`Approve`, `Decline`, `Edit`, `Remove`, `Link member`, `Compare photos`,
`Try again`, `Late check-in`, `Duplicate photo`, `Previously declined`,
`Member not matched`, `Needs review`

Avoid conversational labels such as `Approve anyway`, `Turn it down` or
`Yes, continue`. Use `Approve anyway` only where overriding a specific rule genuinely
needs the emphasis.

**Concise is not lossy.** Keep whatever is needed to tell members apart, identify the
event, show the check-in time, state the actual validation failure, surface a previous
decline reason, and identify a conflict or duplicate. Restructure those facts into
heading, metadata and a short description; do not delete them.

If a message can lose a sentence without changing the officer's decision, remove that
sentence.

```
Late check-in
Grace Okonkwo, Aug 9 Give Kids A Smile, 7:40 PM
Check-in closed at 7:35 PM
[ Approve ]  [ Decline ]
```

## Architectural invariants

Breaking any of these reintroduces a problem the design exists to solve:

1. **Nothing is hardcoded about categories, thresholds, or the Honorary rule.** They are
   rows. A category name, a threshold, which categories exist, and the overall pass rule
   all change from the admin UI with no deploy. A category is a name and an order: there
   is one unit, it is points, and every category's credit counts toward the total.
   Whether a member types the number is `event_categories.credit_mode`, per event.
2. **Honorary status is computed in Postgres**, never in client JS.
3. **The anonymous pages touch no table.** The check-in page and the member portal call
   `SECURITY DEFINER` RPCs only. An anonymous caller can never set `status`.
4. **A category with any history archives, and never deletes.** Every reference is
   `on delete restrict`, so the database refuses to drop one an event or a rule still
   points at, and Retire is what takes it out of the lists that offer a choice while
   last year's events and last year's published rules go on resolving. A category
   nothing references at all is the one exception: it has no history to strand, and
   Delete is offered on it so a name typed by mistake does not sit in the Retired list
   for the rest of the club's life. Eligibility counts events across EVERY year, not
   the year on screen, because a category unused this year is not an unused category.
5. **An event is defined once.** Categories attach via `event_categories`. Never add a
   `category_id` column to `events`.
6. **No auto-approval.** Every attendance record is approved by a person. The triaged
   queue makes that cheap; it does not skip the step.
7. **Photos are never deleted on a timer.** Purging is an operator action, and only
   reviewed records are eligible.
8. **The member portal is not an account, and a member's email is a destination, never a
   login.** Somebody types their name and reads their own points. `members.email` (loaded
   from the dues records by the roster import) is where that member's sign-up
   confirmation goes: `signup_due_emails()` reads it, officers see it, and nothing public
   ever returns it. A sign-up for a member is always emailed at the roster address, never
   at one typed beside the name (docs/09-event-signups.md). Guests on open events give an
   address used only for that sign-up's confirmation.
9. **What the portal exposes is club-facing figures, plus a member's own event-by-event
   attendance for the current year, and nothing else.** Category totals, point totals,
   the honorary verdict, the published rules, and (through `portal_attendance()`) every
   published event of the year with that member's own status against it: attended,
   waiting, declined, upcoming, or nothing. `portal_attendance()` widens this once more,
   precisely: a member's own attendance on an event that has already happened is visible
   even when the event itself has never been published or auto-released, because the
   credit views never gated on publish state and an invisible event's points were
   already counting toward that member's total. This does NOT extend to a future,
   unannounced event: `portal_attendance()` is callable by anonymous id, so an unbounded
   exception would let anyone read a queued event off of whoever already checked into
   it, ahead of the Monday drop. `portal_events()` widens the surface again, for the
   public `/events` page: with no name typed and no login at all, every published (or
   auto-released) event of the year that has not happened yet, its date, time, location,
   attire, sign-up and a member-facing description, and its categories. `portal_events()`
   stays filtered on visibility alone, with no attendance-based exception. Never an
   address, a student id, a note, an officer's decline reason, a photo, anybody else's
   records, or (through `portal_events()`) a member, an attendance status, or
   `events.notes`. The portal has no login, so this is readable by anyone who can open
   the site and type a name, the same decision the leaderboard already makes, and
   `/events` needs no name at all. Migration 30 widens it for sign-ups, precisely:
   `portal_events()` adds whether an event is members only, when it was released, and its
   sign-up form with going and waitlist counts and the email schedule (never a name, an
   address or an answer); `portal_member_names()` lists this year's active roster, the
   leaderboard's names without totals, for the autocomplete; `portal_signup_submit()`
   answers with a place in line and when the email goes out; and the three
   `portal_signup*` link functions answer, by emailed token, only for that one sign-up.
   Migration 32 widens it for penalties (docs/11-penalties.md): `portal_events()` and
   `portal_signup()` add an event's no-show rule (points, category name, grace days), and
   `portal_attendance()` adds the member's own applied penalties for the year, each with
   its points, category and reason. A manual penalty's reason is written by an officer
   for the member to read, and the dialog says so; it is not a review note. Widening that
   surface further means editing the written-out list in
   `test/privileges.test.mjs` on purpose.

## Review workflow

Per the global CLAUDE.md: write the code directly in the main session, no subagents,
then run a Codex adversarial review of the change.
Fix P0 and P1 findings; log the rest.
