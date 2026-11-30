// Fixtures for the officer half of the mock: a small database in the shape the
// migrations actually produce, not the shape the design docs describe.
//
// Sized from docs/00-spreadsheet-findings.md rather than from convenience. The
// queue holds 43 cleanly flagged records because that is the scale in the
// wireframe and because a grid that is comfortable with four tiles and unusable
// with forty is a grid that passes review and fails at a GBM. One of those rows
// carries a member-entered value and must stay out of Routine. Every triage flag in the check
// constraint on attendance_records has at least one record carrying it, so no
// branch of the card renderer is unexercised.
//
// Ids are readable rather than realistic, in the same style as fixtures.mjs.
// Nothing in the client parses them.

const YEAR_CURRENT = 'a0000000-0000-4000-a000-000000000002';
const YEAR_PAST = 'a0000000-0000-4000-a000-000000000001';

const USERS = {
  officer: 'u0000000-0000-4000-a000-00000000001f',
  admin: 'u0000000-0000-4000-a000-00000000002f',
};

// The one fixed auth user behind the shared passcode.
export const ACCOUNTS = {
  'officers@pdsaucf.com': { user_id: USERS.admin, role: 'admin', full_name: null },
};

// Somebody with no account at all, for the "no profile row" branch of the guard.
export const UNKNOWN_EMAIL = 'stranger@example.com';

// What every account above answers to. Deliberately not the club's real
// passcode: this repository is public, the real one lives as a bcrypt hash in
// auth.users and nowhere else, and a test that needed the real value would be
// a test that leaked it. See docs/06-officer-passcode.md.
export const MOCK_PASSCODE = 'mock-passcode';

// Slugs and ids match supabase/migrations/20260811101300_seed_2026_2027.sql, so
// a rule copied off this mock is the same rule the seed describes. Volunteering
// is the one that does not count toward the point total, which is the verified
// behaviour of the old Total column (docs/00-spreadsheet-findings.md).
const CATEGORIES = [
  { id: 'c0000000-0000-4000-a000-000000000001', slug: 'gbms', name: 'GBMs', sort_order: 10 },
  { id: 'c0000000-0000-4000-a000-000000000002', slug: 'volunteering', name: 'Volunteering', sort_order: 20 },
  { id: 'c0000000-0000-4000-a000-000000000005', slug: 'socials', name: 'Socials', sort_order: 30 },
  { id: 'c0000000-0000-4000-a000-000000000009', slug: 'tabling', name: 'Tabling', sort_order: 40 },
  { id: 'c0000000-0000-4000-a000-00000000000a', slug: 'journal-club', name: 'Journal Club', sort_order: 50 },
  { id: 'c0000000-0000-4000-a000-00000000000c', slug: 'media-speaking', name: 'Media Speaking', sort_order: 60 },
  { id: 'c0000000-0000-4000-a000-00000000000b', slug: 'pdsa-post', name: 'PDSA Post', sort_order: 70 },
  { id: 'c0000000-0000-4000-a000-00000000000d', slug: 'media-writing', name: 'Media Writing', sort_order: 80 },
  // The category the no-show penalty on the clinical workshops comes out of.
  { id: 'c0000000-0000-4000-a000-000000000010', slug: 'clinical-workshops', name: 'Clinical Workshops', sort_order: 82 },
  // The year-scoping trap: an event_categories row for YEAR_PAST only (see
  // EVENT_CATEGORIES below, attached to EVENTS[3]), and no requirement
  // measures it. Current-year display usage must read zero; delete-eligibility
  // must not, because the past-year record would dangle.
  { id: 'c0000000-0000-4000-a000-00000000000e', slug: 'last-year-only', name: 'Last Year Only', sort_order: 85 },
  // Genuinely unused: no event_categories row in any year, no requirement
  // measures it. The one category the delete button is actually for.
  { id: 'c0000000-0000-4000-a000-00000000000f', slug: 'unused', name: 'Unused', sort_order: 86 },
  // Already retired. It is what the dead "President Workshops" tab in the old
  // spreadsheet became: nothing measures it, and nothing may delete it either.
  { id: 'c0000000-0000-4000-a000-0000000000ff', slug: 'president-workshops', name: 'President Workshops', sort_order: 90, archived_at: '2026-06-01T00:00:00.000Z' },
];

const EVENTS = [
  {
    id: 'e0000000-0000-4000-a000-000000000001',
    academic_year_id: YEAR_CURRENT,
    title: 'Spring GBM 5',
    occurred_on: '2026-08-11',
    starts_at: '2026-08-11T22:00:00.000Z',
    ends_at: '2026-08-11T23:30:00.000Z',
    is_published: true,
  },
  {
    id: 'e0000000-0000-4000-a000-000000000003',
    academic_year_id: YEAR_CURRENT,
    title: 'Soap Carving',
    occurred_on: '2026-08-10',
    starts_at: '2026-08-10T18:00:00.000Z',
    ends_at: '2026-08-10T20:15:00.000Z',
    is_published: true,
  },
  {
    id: 'e0000000-0000-4000-a000-000000000002',
    academic_year_id: YEAR_CURRENT,
    title: 'Give Kids A Smile',
    occurred_on: '2026-08-09',
    starts_at: null,
    ends_at: null,
    is_published: true,
  },
  {
    // Last year. Nothing from this event may appear in the queue while the
    // current year is selected, which is what the year filter is for.
    id: 'e0000000-0000-4000-a000-00000000000f',
    academic_year_id: YEAR_PAST,
    title: 'Fall GBM 1',
    occurred_on: '2025-09-04',
    starts_at: null,
    ends_at: null,
    is_published: true,
  },
  {
    /*
      THE ONE EVENT THAT COUNTS FOR TWO CATEGORIES.

      docs/04-member-ui.md calls this out as mattering more than it looks: an
      event that earns credit twice has to show both categories in a member's
      record list, or counting twice reads as a bug. Nothing else in these
      fixtures had two, so a portal that drew only the first category would
      have looked correct on every screen there is.

      It carries no attendance records on purpose, so every number on the
      board, in the preview and in the queue is exactly what it was before this
      event existed. The only screens that can see it are the ones that list
      events to pick from.

      One of its two categories reads a number off the submission, which is the
      second thing the portal needs: a missing-credit request for this event
      has to ask for hours, and the label for that field has to come from the
      category rather than from anything in the client.

      Last in the array, because EVENTS[3] is read by name below and by
      IDS.EVENT_LAST_YEAR.
    */
    id: 'e0000000-0000-4000-a000-000000000004',
    academic_year_id: YEAR_CURRENT,
    title: 'Health Fair',
    occurred_on: '2026-08-08',
    starts_at: '2026-08-08T13:00:00.000Z',
    ends_at: '2026-08-08T17:00:00.000Z',
    is_published: true,
  },
];

// The three events this fixture set shares with the anonymous check-in mock,
// which keys its scenarios by token (mock/fixtures.mjs). Giving them the
// scenario's own token is what makes Preview check-in, pressed on the events
// screen, actually open the check-in page for that event locally rather than
// "this link is not valid": the two halves of the mock describe the same three
// events and only ever disagreed about what the QR code says.
const CHECKIN_TOKENS = {
  'e0000000-0000-4000-a000-000000000001': 'gbm',    // Spring GBM 5
  'e0000000-0000-4000-a000-000000000002': 'vol',    // Give Kids A Smile
  'e0000000-0000-4000-a000-000000000003': 'shirt',  // Soap Carving
};

const EVENT_CATEGORIES = [
  { event_id: EVENTS[0].id, category_id: CATEGORIES[0].id, credit_mode: 'fixed', fixed_credit: 1 },
  { event_id: EVENTS[1].id, category_id: CATEGORIES[2].id, credit_mode: 'fixed', fixed_credit: 1 },
  { event_id: EVENTS[2].id, category_id: CATEGORIES[1].id, credit_mode: 'from_submission', fixed_credit: 1 },
  { event_id: EVENTS[3].id, category_id: CATEGORIES[0].id, credit_mode: 'fixed', fixed_credit: 1 },
  // Fall GBM 1 (EVENTS[3], YEAR_PAST) also carries the "Last Year Only"
  // category, so this category has a real all-year reference despite showing
  // zero events for the current year. See the CATEGORIES entry above.
  { event_id: EVENTS[3].id, category_id: 'c0000000-0000-4000-a000-00000000000e', credit_mode: 'fixed', fixed_credit: 1 },
  // Health Fair: Tabling, and Volunteering hours off the submission.
  { event_id: EVENTS[4].id, category_id: CATEGORIES[3].id, credit_mode: 'fixed', fixed_credit: 1 },
  { event_id: EVENTS[4].id, category_id: CATEGORIES[1].id, credit_mode: 'from_submission', fixed_credit: 1 },
];

// Soap Carving is already, in the review queue's own fixture narrative
// above, "the event that requires one" (a photo): record #4 in the flagged
// zone is a check-in with no photo attached for exactly this event. This is
// that requirement made real as a row, for the events screen to read and
// edit.
const EVENT_EVIDENCE = [
  {
    id: 'v1000000-0000-4000-a000-000000000001',
    event_id: EVENTS[1].id,
    kind: 'shirt_photo',
    is_required: true,
    prompt: null,
  },
];

// One term for the current year, so events.js has something to prove the
// term field appears when a year actually has terms. Last year carries none,
// which is the other half of that: the field has to stay absent there.
const TERMS = [
  {
    id: 't0000000-0000-4000-a000-000000000001',
    academic_year_id: YEAR_CURRENT,
    label: 'Fall 2026',
    starts_on: '2026-08-01',
    ends_on: '2026-12-15',
  },
  {
    id: 't0000000-0000-4000-a000-000000000002',
    academic_year_id: YEAR_CURRENT,
    label: 'Spring 2027',
    starts_on: '2027-01-05',
    ends_on: '2027-05-31',
  },
];

// ---------------------------------------------------------------------------
// The roster
// ---------------------------------------------------------------------------
// The first four are the ones the flagged cards need. "Abigail Catto" and
// "Abby Catto" exist as two rows on purpose: that pair is what the duplicate
// person flag is about, and it is what makes ranking a typed-in "Abby Cato"
// genuinely ambiguous rather than a trick question.

const NAMED = [
  ['m0000000-0000-4000-a000-000000000001', 'Abigail', 'Catto', 'abigail.catto@knights.ucf.edu'],
  ['m0000000-0000-4000-a000-000000000002', 'Abby', 'Catto', null],
  ['m0000000-0000-4000-a000-000000000003', 'Catherine', 'Diaz', 'cdiaz@knights.ucf.edu'],
  ['m0000000-0000-4000-a000-000000000004', 'Aaron', 'Ozan', null],
  ['m0000000-0000-4000-a000-000000000005', 'Priya', 'Raman', 'priya@knights.ucf.edu'],
  ['m0000000-0000-4000-a000-000000000006', 'Marcus', 'Bell', 'mbell@knights.ucf.edu'],
  ['m0000000-0000-4000-a000-000000000007', 'Sofia', 'Marchetti', null],
  ['m0000000-0000-4000-a000-000000000008', 'Jonathan', 'Pak', null],
  ['m0000000-0000-4000-a000-000000000009', 'Leah', 'Ortiz', null],
  ['m0000000-0000-4000-a000-00000000000a', 'Daniel', 'Nguyen', null],
  ['m0000000-0000-4000-a000-00000000000b', 'Grace', 'Okonkwo', null],
  ['m0000000-0000-4000-a000-00000000000c', 'Ethan', 'Wallace', null],
];

const FIRST_NAMES = [
  'Ana', 'Devin', 'Priyanka', 'Luis', 'Mei', 'Tobi', 'Hannah', 'Omar', 'Ruby', 'Sean',
  'Ines', 'Kwame', 'Talia', 'Victor', 'Nadia', 'Elliot', 'Rosa', 'Amir', 'Freya', 'Noah',
  'Ivy', 'Diego', 'Simone', 'Rahul', 'Clara', 'Malik', 'Yara', 'Peter', 'Anika', 'Jonas',
  'Lena', 'Caleb', 'Sana', 'Theo', 'Maya', 'Felix', 'Zoe', 'Idris', 'Nora', 'Emeka',
  'Camila', 'Hugo', 'Aisha',
];

const LAST_NAMES = [
  'Silva', 'Mehta', 'Brown', 'Okafor', 'Lindqvist', 'Barros', 'Cheng', 'Haddad', 'Novak', 'Fisher',
  'Duarte', 'Mensah', 'Kaplan', 'Romero', 'Osei', 'Whitfield', 'Iqbal', 'Petrov', 'Sandoval', 'Kim',
  'Adeyemi', 'Moreau', 'Castellanos', 'Bianchi', 'Nakamura', 'Ferreira', 'Hassan', 'Larsen', 'Volkov', 'Ibarra',
  'Rashid', 'Guerrero', 'Bergstrom', 'Tran', 'Almeida', 'Kowalski', 'Ndiaye', 'Salazar', 'Weiss', 'Oyelaran',
  'Pereira', 'Dubois', 'Mbeki',
];

/*
  Members who clear every requirement except GBMs.

  WHY THEY EXIST. Everyone else's credit follows a single strength dial, so the
  GBMs cut, the Socials cut and the Tabling cut all land on exactly the same
  people: nobody is held back by GBMs alone. A preview built on that roster
  reads the same number whatever the GBMs threshold is set to, which makes
  "lowering a threshold lets more members through" unfalsifiable. It cannot go
  red when the preview is broken, because it cannot go green when it works.

  These six sit between the two values the check uses. They fail at 9 and pass
  at 3, and they pass everything else, so the GBMs threshold is the only thing
  between them and Honorary. Names are deliberately nothing like "Abby Cato" or
  "Tobias Renner": those two are ranked against the whole roster in
  verify-admin.mjs, and a near miss here would change what that screen offers.
*/
const NEARLY = [
  ['Wren', 'Vasquez'],
  ['Kojo', 'Boateng'],
  ['Margit', 'Halvorsen'],
  ['Sunil', 'Bhattacharya'],
  ['Ilse', 'Vandenberg'],
  ['Pemba', 'Dorjee'],
];

/*
  Somebody who was here last year and has not been put on this year's list yet.

  WHY THEY EXIST. This is the person an import has to FIND rather than create
  again, and a matcher built from this year's enrollments cannot see them at
  all: they have no row for this year, which is the whole point. With the
  address below, importing them as new collides with the unique index on
  members.email and fails the run; without one it would quietly file a second
  person. Both are silent until somebody notices the roster holds two of them.

  They carry no attendance history, so no count on the board or in the preview
  moves because of them, and the name resembles nobody else's, so they raise no
  duplicate pair.
*/
const RETURNING = [
  'm3000000-0000-4000-a000-000000000001',
  'Rowan',
  'Vance',
  'rowan.vance@knights.ucf.edu',
];

/*
  Retroactive matching. Genuinely earlier, genuinely unmatched
  attendance_records, for fn_retroactive_match_candidates() and
  link_retroactive_matches() to have something real to find. Names are
  deliberately unlike anybody else in this file, so none of them accidentally
  raise a v_possible_duplicate_members pair or a CSV-import fuzzy match that
  some other check depends on.

  RETRO_MEMBER carries one exact_email candidate, one name_match candidate,
  and one candidate with no genuine resemblance at all (below
  RETRO_NAME_FLOOR, never offered), plus a third exact_email candidate held
  back for the "rejected out from under a stale preview" outcome. It is
  enrolled for YEAR_CURRENT only, which is what makes RECORD_RETRO_WRONG_YEAR
  (claiming her email, but an event from YEAR_PAST) a genuine wrong_year case
  rather than a contrived one.

  RETRO_MERGE_LOSER and RETRO_MERGE_SURVIVOR are for the followed_merge path:
  two candidates claim the loser's email, so a merge_members() call mid-test
  can be followed on both the read and the write.

  RETRO_CONFLICT_MEMBER already holds a live record for the one event
  RECORD_RETRO_CONFLICT also claims, so linking it collides with
  one_live_record_per_member_event the moment it is tried, the same
  pre-existing collision merge_members() and review_records() already guard
  against elsewhere in this file.
*/
const RETRO = {
  member: 'm4000000-0000-4000-a000-000000000001',
  mergeLoser: 'm4000000-0000-4000-a000-000000000002',
  mergeSurvivor: 'm4000000-0000-4000-a000-000000000003',
  conflictMember: 'm4000000-0000-4000-a000-000000000004',
};

const RETRO_MEMBERS = [
  [RETRO.member, 'Xiomara', 'Petrenko', 'xiomara.petrenko@knights.ucf.edu'],
  [RETRO.mergeLoser, 'Fionnuala', 'Askew', 'fionnuala.askew@knights.ucf.edu'],
  [RETRO.mergeSurvivor, 'Yevgenia', 'Marchant', 'yevgenia.marchant@knights.ucf.edu'],
  [RETRO.conflictMember, 'Torvald', 'Quillfeather', 'torvald.quillfeather@knights.ucf.edu'],
];

const RETRO_RECORD = {
  email: 'r4000000-0000-4000-a000-000000000001',
  name: 'r4000000-0000-4000-a000-000000000002',
  tooFar: 'r4000000-0000-4000-a000-000000000003',
  race: 'r4000000-0000-4000-a000-000000000004',
  wrongYear: 'r4000000-0000-4000-a000-000000000005',
  mergeA: 'r4000000-0000-4000-a000-000000000006',
  mergeB: 'r4000000-0000-4000-a000-000000000007',
  conflict: 'r4000000-0000-4000-a000-000000000008',
  forAdd: 'r4000000-0000-4000-a000-000000000009',
  forImport: 'r4000000-0000-4000-a000-00000000000a',
  // Claims the SURVIVOR's own email, not the loser's: once merge_members()
  // runs, fn_retroactive_match_candidates(loserId) matches against the
  // resolved (survivor) member's identity, not the tombstone's, the same
  // way the real migration's own RECORD.mergeCandidate does (filed under
  // the survivor's address, asked about by the loser's old id). mergeA and
  // mergeB above claim the LOSER's identity instead, on purpose: they are
  // for the WRITE-side race, where a stale preview already captured their
  // ids before the merge and link_retroactive_matches() never re-derives a
  // match, it only re-resolves the member and re-checks the guards.
  mergeReadSide: 'r4000000-0000-4000-a000-00000000000c',

  // Held back for verify-board.mjs's own race and rendering checks, never
  // touched by anything above. alreadyLinked claims her email at SOAP, so it
  // can be linked to somebody ELSE first and prove already_linked does not
  // read as this member's own success. reasonEmail and reasonName both sit
  // at GKAS, an event no other Xiomara-claimed record above uses, so the
  // pair can be told apart from every other candidate on her list by event
  // title alone, and told apart from EACH OTHER by their reason text: one an
  // identity (matching email), one a resemblance (matching name, wrong
  // email). Together they prove that reason text survives a decision.
  alreadyLinked: 'r4000000-0000-4000-a000-00000000000d',
  reasonEmail: 'r4000000-0000-4000-a000-00000000000e',
  reasonName: 'r4000000-0000-4000-a000-00000000000f',
};

// Two people nobody has heard of yet, each with one earlier check-in
// waiting. Used only to prove an import's courtesy retro scan cannot be
// overwritten by a slower, earlier-started import's own scan: see the
// "an import scan" check in verify-board.mjs. Distinctive names on purpose,
// unlike FIRST_NAMES/LAST_NAMES above, so importing them raises no fuzzy
// match and needs no decision before the run.
const IMPORT_RACE = {
  first: { name: 'Perpetua Thistlewood', email: 'perpetua.thistlewood@knights.ucf.edu' },
  second: { name: 'Cornelius Applewhite', email: 'cornelius.applewhite@knights.ucf.edu' },
};

/*
  The storage screen. Written against
  supabase/migrations/20260815100000_storage_ops.sql, whose eligibility rule
  is exactly three things: the record's own status (approved or rejected,
  nothing else), whether the evidence row already carries a purged_at, and
  the event's occurred_on against the retention window (12 months by
  default, the app_settings default below). None of that needs a category or
  a requirement, so the events these ids belong to carry neither.

  eventOldA and eventOldB sit well before the twelve-month cutoff and are
  what the "ready to clear" preview and the confirmation dialog's per-event
  checkboxes exist to show: two events, so unchecking one in the dialog
  really does leave the other behind. eventOldRejected is equally old but
  the one record on it was REJECTED, not approved, which purge_evidence()
  treats as just as eligible. eventOldPending is equally old too, but its
  record is still pending, which must never turn up in a preview however far
  past the window it sits. eventRecent is approved and reviewed but inside
  the window, so a preview that forgot the cutoff entirely would still look
  right without it.

  runClean, runOutstanding and runOrphan are three rows of "Previously
  cleared" history, attributed to two different people so the by-line is
  exercised, and one of them (runOutstanding) left with objects nobody has
  confirmed deleting, which is what the "Finish deleting" path on the screen
  is for.
*/
const STORAGE = {
  eventOldA: 's0000000-0000-4000-a000-000000000001',
  eventOldB: 's0000000-0000-4000-a000-000000000002',
  eventOldRejected: 's0000000-0000-4000-a000-000000000003',
  eventOldPending: 's0000000-0000-4000-a000-000000000004',
  eventRecent: 's0000000-0000-4000-a000-000000000005',
  runClean: 'p8000000-0000-4000-a000-000000000001',
  runOutstanding: 'p8000000-0000-4000-a000-000000000002',
  runOrphan: 'p8000000-0000-4000-a000-000000000003',
};

function buildMembers() {
  const members = NAMED.map(([id, first, last, email]) => ({
    id,
    first_name: first,
    last_name: last,
    preferred_name: null,
    email,
    ucf_nid: null,
    display_name: `${first} ${last}`,
    notes: null,
    merged_into_id: null,
    created_at: '2025-08-20T12:00:00.000Z',
    archived_at: null,
  }));

  for (let i = 0; i < 43; i += 1) {
    const first = FIRST_NAMES[i % FIRST_NAMES.length];
    const last = LAST_NAMES[i % LAST_NAMES.length];
    members.push({
      id: `m1000000-0000-4000-a000-${String(i + 1).padStart(12, '0')}`,
      first_name: first,
      last_name: last,
      preferred_name: null,
      email: `${first.toLowerCase()}.${last.toLowerCase()}@knights.ucf.edu`,
      ucf_nid: null,
      display_name: `${first} ${last}`,
      notes: null,
      merged_into_id: null,
      created_at: '2026-08-01T12:00:00.000Z',
      archived_at: null,
    });
  }

  NEARLY.forEach(([first, last], i) => {
    members.push({
      id: `m2000000-0000-4000-a000-${String(i + 1).padStart(12, '0')}`,
      first_name: first,
      last_name: last,
      preferred_name: null,
      email: `${first.toLowerCase()}.${last.toLowerCase()}@knights.ucf.edu`,
      ucf_nid: null,
      display_name: `${first} ${last}`,
      notes: null,
      merged_into_id: null,
      created_at: '2026-08-01T12:00:00.000Z',
      archived_at: null,
    });
  });

  members.push({
    id: RETURNING[0],
    first_name: RETURNING[1],
    last_name: RETURNING[2],
    preferred_name: null,
    email: RETURNING[3],
    ucf_nid: null,
    display_name: `${RETURNING[1]} ${RETURNING[2]}`,
    notes: null,
    merged_into_id: null,
    created_at: '2025-08-20T12:00:00.000Z',
    archived_at: null,
  });

  RETRO_MEMBERS.forEach(([id, first, last, email]) => {
    members.push({
      id,
      first_name: first,
      last_name: last,
      preferred_name: null,
      email,
      ucf_nid: null,
      display_name: `${first} ${last}`,
      notes: null,
      merged_into_id: null,
      created_at: '2026-08-01T12:00:00.000Z',
      archived_at: null,
    });
  });

  return members;
}

const DUPLICATE_HASH = 'sha256-shared-between-two-events-0000000000000000';

// The rules. Two published sets: this year's, which is what "Edit as draft"
// clones, and last year's, which is what "Copy from" copies.
const SET_CURRENT = 'd0000000-0000-4000-a000-000000000001';
const SET_PAST = 'd0000000-0000-4000-a000-000000000002';

const NODES = {
  root: 'f0000000-0000-4000-a000-000000000000',
  gbms: 'f0000000-0000-4000-a000-000000000001',
  volunteering: 'f0000000-0000-4000-a000-000000000002',
  socials: 'f0000000-0000-4000-a000-000000000003',
  tabling: 'f0000000-0000-4000-a000-000000000004',
  editorial: 'f0000000-0000-4000-a000-000000000005',
  speaking: 'f0000000-0000-4000-a000-000000000006',
  writing: 'f0000000-0000-4000-a000-000000000007',
  pastRoot: 'f1000000-0000-4000-a000-000000000000',
  pastGbms: 'f1000000-0000-4000-a000-000000000001',
  pastSocials: 'f1000000-0000-4000-a000-000000000002',
};

/**
 * Rebuilt from scratch on every /__mock/reset, so one check cannot leave state
 * behind for the next one. Everything below is plain data: the server owns all
 * of the behaviour.
 */
export function buildDatabase() {
  const members = buildMembers();
  const byName = (name) => members.find((m) => m.display_name === name);

  const notEnrolled = byName('Sofia Marchetti');

  const enrollments = members
    .filter((m) => m.id !== notEnrolled.id && m.id !== RETURNING[0])
    .map((m) => ({
      member_id: m.id,
      academic_year_id: YEAR_CURRENT,
      status: 'active',
      joined_on: '2026-08-01',
    }));

  // Last year only. See RETURNING above.
  enrollments.push({
    member_id: RETURNING[0],
    academic_year_id: YEAR_PAST,
    status: 'active',
    joined_on: '2025-08-19',
  });

  // A long history on the roster row somebody is claiming, so the claims card
  // has something to say beyond a name.
  enrollments.push({
    member_id: byName('Abigail Catto').id,
    academic_year_id: YEAR_PAST,
    status: 'active',
    joined_on: '2025-08-19',
  });

  const attendance = [];
  const evidence = [];
  let evidenceSeq = 0;

  // byteSize defaults to a plausible compressed shirt photo, and is only ever
  // varied by the storage fixtures below: giving each one a distinct size is
  // what lets fn_storage_usage()'s bytes_held and a purge run's bytes_freed
  // be told apart from a row count that merely looks right.
  //
  // Returns the pushed row itself, not just its path, because the storage
  // fixtures also need to stamp purged_at on one of these after the fact, to
  // prove an already-cleared photo does not reappear just because its event
  // is eligible again.
  const addEvidence = (recordId, kind, sha256, byteSize = 184320) => {
    evidenceSeq += 1;
    const objectPath = `${YEAR_CURRENT}/${kind}/photo-${String(evidenceSeq).padStart(3, '0')}.jpg`;
    const row = {
      id: `v0000000-0000-4000-a000-${String(evidenceSeq).padStart(12, '0')}`,
      attendance_record_id: recordId,
      kind,
      provider: 'supabase',
      object_path: objectPath,
      drive_file_id: null,
      content_type: 'image/jpeg',
      byte_size: byteSize,
      sha256: sha256 ?? `sha256-${recordId}`,
      uploaded_at: '2026-08-11T18:02:00.000Z',
      archived_at: null,
      purged_at: null,
    };
    evidence.push(row);
    return row;
  };

  const add = (record) => {
    const row = {
      claimed_name: null,
      claimed_email: null,
      member_id: null,
      status: 'pending',
      source: 'self_checkin',
      submitted_value: null,
      flags: [],
      reviewed_by: null,
      reviewed_at: null,
      review_note: null,
      // The member's own words, added by migration 18. Only
      // request_missing_credit() writes it, so every fixture row carries null.
      member_note: null,
      created_at: record.submitted_at,
      ...record,
    };
    attendance.push(row);
    return row;
  };

  const GBM = EVENTS[0].id;
  const SOAP = EVENTS[1].id;
  const GKAS = EVENTS[2].id;
  const LAST_YEAR = EVENTS[3].id;

  // ---- the flagged zone ---------------------------------------------------

  // 1. Typed their name in, and the roster has somebody very close.
  const unmatchedClose = add({
    id: 'r0000000-0000-4000-a000-000000000001',
    event_id: GBM,
    claimed_name: 'Abby Cato',
    claimed_email: 'abby.cato@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:01:00.000Z',
  });
  addEvidence(unmatchedClose.id, 'shirt_photo');

  // 2. Typed their name in, and nobody on the roster is close. This is the
  //    empty-roster case in miniature: the only way through is to create them.
  const unmatchedNew = add({
    id: 'r0000000-0000-4000-a000-000000000002',
    event_id: GBM,
    claimed_name: 'Tobias Renner',
    claimed_email: 'tobias.renner@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:03:00.000Z',
  });
  addEvidence(unmatchedNew.id, 'shirt_photo');

  // 3. The same image as an earlier event.
  const duplicatePhoto = add({
    id: 'r0000000-0000-4000-a000-000000000003',
    event_id: SOAP,
    member_id: byName('Marcus Bell').id,
    flags: ['duplicate_photo'],
    submitted_at: '2026-08-10T19:10:00.000Z',
  });
  addEvidence(duplicatePhoto.id, 'shirt_photo', DUPLICATE_HASH);

  // The earlier record the duplicate matches, already approved, last year.
  const earlier = add({
    id: 'r0000000-0000-4000-a000-000000000004',
    event_id: LAST_YEAR,
    member_id: byName('Marcus Bell').id,
    status: 'approved',
    reviewed_at: '2025-09-05T10:00:00.000Z',
    submitted_at: '2025-09-04T18:30:00.000Z',
  });
  addEvidence(earlier.id, 'shirt_photo', DUPLICATE_HASH);

  // 4. No photo, on the event that requires one.
  add({
    id: 'r0000000-0000-4000-a000-000000000005',
    event_id: SOAP,
    member_id: byName('Leah Ortiz').id,
    flags: ['missing_evidence'],
    submitted_at: '2026-08-10T19:14:00.000Z',
  });

  // 5. On the roster, but not on this year of it.
  const notEnrolledRecord = add({
    id: 'r0000000-0000-4000-a000-000000000006',
    event_id: GBM,
    member_id: notEnrolled.id,
    flags: ['not_enrolled'],
    submitted_at: '2026-08-11T18:05:00.000Z',
  });
  addEvidence(notEnrolledRecord.id, 'shirt_photo');

  // 6. Turned down once already, with the reason still attached to that row.
  add({
    id: 'r0000000-0000-4000-a000-000000000007',
    event_id: GBM,
    member_id: byName('Aaron Ozan').id,
    status: 'rejected',
    review_note: 'Photo was taken in the car park after everyone had left.',
    reviewed_at: '2026-08-11T21:00:00.000Z',
    submitted_at: '2026-08-11T18:06:00.000Z',
  });
  const retry = add({
    id: 'r0000000-0000-4000-a000-000000000008',
    event_id: GBM,
    member_id: byName('Aaron Ozan').id,
    flags: ['previously_rejected'],
    submitted_at: '2026-08-11T18:40:00.000Z',
  });
  addEvidence(retry.id, 'shirt_photo');

  // 7. The roster holds a very similar name, so the wrong one may well have
  //    been tapped.
  const similar = add({
    id: 'r0000000-0000-4000-a000-000000000009',
    event_id: GBM,
    member_id: byName('Abby Catto').id,
    flags: ['possible_duplicate_person'],
    submitted_at: '2026-08-11T18:07:00.000Z',
  });
  addEvidence(similar.id, 'shirt_photo');

  // 8. Volunteering hours, filed after the window closed.
  add({
    id: 'r0000000-0000-4000-a000-00000000000a',
    event_id: GKAS,
    member_id: byName('Grace Okonkwo').id,
    submitted_value: 3.5,
    flags: ['outside_window'],
    submitted_at: '2026-08-09T23:40:00.000Z',
  });

  // ---- retroactive matching -------------------------------------------------
  // Genuinely earlier, genuinely unmatched. See the RETRO comment above for
  // what each one is for.

  const HEALTH_FAIR = EVENTS[4].id;

  add({
    id: RETRO_RECORD.email,
    event_id: GBM,
    claimed_name: 'Xiomara Petrenko',
    // Case-varied and with an interior dot, so this also proves the mock's
    // normaliseEmailForMatch() ran rather than a plain lowercase compare.
    claimed_email: 'Xiomara.Petrenko@Knights.UCF.EDU',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:20:00.000Z',
  });

  // Same name, normalised-exact, but an email that matches nobody: a
  // resemblance, never an identity.
  add({
    id: RETRO_RECORD.name,
    event_id: SOAP,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'someone.else@example.test',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-10T19:20:00.000Z',
  });

  // No genuine resemblance at all, below RETRO_NAME_FLOOR and no email match.
  // Never offered as a candidate for anybody.
  add({
    id: RETRO_RECORD.tooFar,
    event_id: GKAS,
    claimed_name: 'Zephyr Quillon',
    claimed_email: 'zephyr.quillon@example.test',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-09T19:20:00.000Z',
  });

  // Looks fine at preview time. Held back for the "rejected out from under a
  // stale preview" outcome: another officer runs review_records() on it
  // between the preview and Confirm.
  add({
    id: RETRO_RECORD.race,
    event_id: HEALTH_FAIR,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'Xiomara.Petrenko@Knights.UCF.EDU',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-08T19:20:00.000Z',
  });

  // Her own email, but the event is LAST_YEAR and she is enrolled for
  // YEAR_CURRENT only: never offered as a candidate, and a direct link
  // attempt reports wrong_year rather than writing anything.
  add({
    id: RETRO_RECORD.wrongYear,
    event_id: LAST_YEAR,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'Xiomara.Petrenko@Knights.UCF.EDU',
    flags: ['unmatched_name'],
    submitted_at: '2025-09-04T19:20:00.000Z',
  });

  // Two candidates claiming the merge loser's email, for the followed_merge
  // path on both the read and the write.
  add({
    id: RETRO_RECORD.mergeA,
    event_id: GBM,
    claimed_name: 'Fionnuala Askew',
    claimed_email: 'fionnuala.askew@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:22:00.000Z',
  });
  add({
    id: RETRO_RECORD.mergeB,
    event_id: SOAP,
    claimed_name: 'Fionnuala Askew',
    claimed_email: 'fionnuala.askew@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-10T19:22:00.000Z',
  });

  // Claims the survivor's own email. Never a candidate for the loser before
  // any merge, only for the survivor, whether asked about directly or (once
  // merged) by the loser's old id. See the RETRO_RECORD comment above.
  add({
    id: RETRO_RECORD.mergeReadSide,
    event_id: GKAS,
    claimed_name: 'Yevgenia Marchant',
    claimed_email: 'yevgenia.marchant@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-09T19:22:00.000Z',
  });

  // Already holds a live record for GBM (below), so linking this one
  // collides with one_live_record_per_member_event.
  add({
    id: RETRO_RECORD.conflict,
    event_id: GBM,
    claimed_name: 'Torvald Quillfeather',
    claimed_email: 'torvald.quillfeather@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:24:00.000Z',
  });
  add({
    id: 'r4000000-0000-4000-a000-00000000000b',
    event_id: GBM,
    member_id: RETRO.conflictMember,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2026-08-05T20:00:00.000Z',
    submitted_at: '2026-08-05T18:00:00.000Z',
  });

  // Held back. See the RETRO_RECORD comment above for what each is for.
  add({
    id: RETRO_RECORD.alreadyLinked,
    event_id: SOAP,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'Xiomara.Petrenko@Knights.UCF.EDU',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-07T19:20:00.000Z',
  });
  add({
    id: RETRO_RECORD.reasonEmail,
    event_id: GKAS,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'Xiomara.Petrenko@Knights.UCF.EDU',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-06T19:20:00.000Z',
  });
  add({
    id: RETRO_RECORD.reasonName,
    event_id: GKAS,
    claimed_name: 'Xiomara Petrenko',
    claimed_email: 'reason-name-only@example.test',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-06T19:21:00.000Z',
  });

  // For the import-race check: two brand-new people, each with one earlier
  // check-in, created by two separate imports in verify-board.mjs rather
  // than by any member fixture here.
  add({
    id: 'r4000000-0000-4000-a000-000000000010',
    event_id: GBM,
    claimed_name: IMPORT_RACE.first.name,
    claimed_email: IMPORT_RACE.first.email,
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:30:00.000Z',
  });
  add({
    id: 'r4000000-0000-4000-a000-000000000011',
    event_id: GBM,
    claimed_name: IMPORT_RACE.second.name,
    claimed_email: IMPORT_RACE.second.email,
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:31:00.000Z',
  });

  // For the roster screen: an officer adding or importing somebody whose
  // typed name matches a check-in already sitting in the queue, filed by
  // nobody the roster has ever heard of. No member fixture behind either:
  // they are created by the Add form and by the import itself.
  add({
    id: RETRO_RECORD.forAdd,
    event_id: GBM,
    claimed_name: 'Beatrix Hallworth',
    claimed_email: 'beatrix.hallworth@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-11T18:26:00.000Z',
  });
  add({
    id: RETRO_RECORD.forImport,
    event_id: SOAP,
    claimed_name: 'Endellion Marrow',
    claimed_email: 'endellion.marrow@knights.ucf.edu',
    flags: ['unmatched_name'],
    submitted_at: '2026-08-10T19:26:00.000Z',
  });

  // ---- the routine zone ---------------------------------------------------
  // 42 roster-matched members, inside the window, photo attached, no flags.
  // The first apparent routine record instead carries 99 member-entered
  // points. Its stored flags are still empty, proving the review client uses
  // the durable value and source rather than trusting flags for this decision.

  const routineMembers = members.filter((m) => m.id.startsWith('m1000000'));
  routineMembers.forEach((member, index) => {
    const record = add({
      id: `r1000000-0000-4000-a000-${String(index + 1).padStart(12, '0')}`,
      event_id: index === 0 ? GKAS : GBM,
      member_id: member.id,
      submitted_value: index === 0 ? 99 : null,
      submitted_at: new Date(Date.parse('2026-08-11T18:10:00.000Z') + index * 9000).toISOString(),
    });
    addEvidence(record.id, 'shirt_photo');
  });

  // ---- the storage screen ---------------------------------------------------
  // See the STORAGE comment above for why each event and record exists.

  const storageEvents = [
    { id: STORAGE.eventOldA, academic_year_id: YEAR_PAST, title: 'Career Night', occurred_on: '2025-03-10', is_published: true },
    { id: STORAGE.eventOldB, academic_year_id: YEAR_PAST, title: 'Movie Night', occurred_on: '2025-03-24', is_published: true },
    { id: STORAGE.eventOldRejected, academic_year_id: YEAR_PAST, title: 'Blood Drive', occurred_on: '2025-04-07', is_published: true },
    { id: STORAGE.eventOldPending, academic_year_id: YEAR_PAST, title: 'Beach Cleanup', occurred_on: '2025-04-21', is_published: true },
    { id: STORAGE.eventRecent, academic_year_id: YEAR_CURRENT, title: 'Trivia Night', occurred_on: '2026-08-10', is_published: true },
  ];

  // Two reviewed, unpurged photos at eventOldA, plus a third that an earlier
  // run already cleared: proof that an already-purged row does not reappear
  // in the preview or the usage bar just because its event is eligible again.
  const storageA1 = add({
    id: 's1000000-0000-4000-a000-000000000001',
    event_id: STORAGE.eventOldA,
    member_id: byName('Daniel Nguyen').id,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2025-03-11T10:00:00.000Z',
    submitted_at: '2025-03-10T18:00:00.000Z',
  });
  addEvidence(storageA1.id, 'shirt_photo', undefined, 262144);

  const storageA2 = add({
    id: 's1000000-0000-4000-a000-000000000002',
    event_id: STORAGE.eventOldA,
    member_id: byName('Jonathan Pak').id,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2025-03-11T10:05:00.000Z',
    submitted_at: '2025-03-10T18:05:00.000Z',
  });
  addEvidence(storageA2.id, 'shirt_photo', undefined, 307200);

  const storageAPurged = add({
    id: 's1000000-0000-4000-a000-000000000003',
    event_id: STORAGE.eventOldA,
    member_id: byName('Priya Raman').id,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2025-03-11T10:10:00.000Z',
    submitted_at: '2025-03-10T18:10:00.000Z',
  });
  const storagePurgedEvidence = addEvidence(storageAPurged.id, 'shirt_photo', undefined, 200000);
  storagePurgedEvidence.purged_at = '2026-06-01T10:00:00.000Z';
  storagePurgedEvidence.purge_run_id = STORAGE.runClean;

  const storageB1 = add({
    id: 's1000000-0000-4000-a000-000000000004',
    event_id: STORAGE.eventOldB,
    member_id: byName('Leah Ortiz').id,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2025-03-25T09:00:00.000Z',
    submitted_at: '2025-03-24T19:00:00.000Z',
  });
  addEvidence(storageB1.id, 'shirt_photo', undefined, 358400);

  // Rejected, not approved, and just as eligible: purge_evidence() reads
  // status in ('approved', 'rejected'), never just the one.
  const storageRejected = add({
    id: 's1000000-0000-4000-a000-000000000005',
    event_id: STORAGE.eventOldRejected,
    member_id: byName('Catherine Diaz').id,
    status: 'rejected',
    review_note: 'Shirt not visible in the photo.',
    reviewed_by: USERS.officer,
    reviewed_at: '2025-04-08T09:00:00.000Z',
    submitted_at: '2025-04-07T19:00:00.000Z',
  });
  addEvidence(storageRejected.id, 'shirt_photo', undefined, 184320);

  // Equally old, but still pending: never eligible, however far past the
  // window it sits.
  const storagePending = add({
    id: 's1000000-0000-4000-a000-000000000006',
    event_id: STORAGE.eventOldPending,
    member_id: byName('Grace Okonkwo').id,
    submitted_at: '2025-04-21T18:00:00.000Z',
  });
  addEvidence(storagePending.id, 'shirt_photo', undefined, 184320);

  // Reviewed and approved, but inside the retention window: a preview that
  // forgot the cutoff entirely would still look right without this one.
  const storageRecent = add({
    id: 's1000000-0000-4000-a000-000000000007',
    event_id: STORAGE.eventRecent,
    member_id: byName('Ethan Wallace').id,
    status: 'approved',
    reviewed_by: USERS.officer,
    reviewed_at: '2026-08-10T20:00:00.000Z',
    submitted_at: '2026-08-10T18:00:00.000Z',
  });
  addEvidence(storageRecent.id, 'shirt_photo', undefined, 184320);

  // ---- purge history ---------------------------------------------------
  // Three rows for "Previously cleared": one attributed to the officer, one
  // to the admin, and the third the orphaned-uploads kind, whose bytes are
  // always "size unknown" rather than a number the screen has no way to know.
  const purgeRuns = [
    {
      id: STORAGE.runClean,
      performed_by: USERS.officer,
      performed_at: '2026-06-01T10:00:00.000Z',
      kind: 'evidence',
      retention_months: 12,
      evidence_count: 1,
      bytes_freed: 200000,
      event_ids: [STORAGE.eventOldA],
    },
    {
      // Left outstanding on purpose: two of its three objects were never
      // confirmed deleted from Storage, which is exactly the state
      // "Finish deleting" exists for.
      id: STORAGE.runOutstanding,
      performed_by: USERS.admin,
      performed_at: '2026-07-15T09:30:00.000Z',
      kind: 'evidence',
      retention_months: 12,
      evidence_count: 3,
      bytes_freed: 552960,
      event_ids: [STORAGE.eventOldRejected],
    },
    {
      id: STORAGE.runOrphan,
      performed_by: USERS.officer,
      performed_at: '2026-05-01T14:00:00.000Z',
      kind: 'orphaned_uploads',
      retention_months: null,
      evidence_count: 2,
      bytes_freed: 0,
      event_ids: [],
    },
  ];

  const purgeRunObjects = [
    {
      id: 'q8000000-0000-4000-a000-000000000001',
      purge_run_id: STORAGE.runClean,
      bucket: 'evidence',
      object_path: storagePurgedEvidence.object_path,
      deleted_at: '2026-06-01T10:05:00.000Z',
    },
    {
      id: 'q8000000-0000-4000-a000-000000000002',
      purge_run_id: STORAGE.runOutstanding,
      bucket: 'evidence',
      object_path: `${YEAR_PAST}/shirt_photo/outstanding-1.jpg`,
      deleted_at: '2026-07-15T09:35:00.000Z',
    },
    {
      id: 'q8000000-0000-4000-a000-000000000003',
      purge_run_id: STORAGE.runOutstanding,
      bucket: 'evidence',
      object_path: `${YEAR_PAST}/shirt_photo/outstanding-2.jpg`,
      deleted_at: null,
    },
    {
      id: 'q8000000-0000-4000-a000-000000000004',
      purge_run_id: STORAGE.runOutstanding,
      bucket: 'evidence',
      object_path: `${YEAR_PAST}/shirt_photo/outstanding-3.jpg`,
      deleted_at: null,
    },
    {
      id: 'q8000000-0000-4000-a000-000000000005',
      purge_run_id: STORAGE.runOrphan,
      bucket: 'evidence',
      object_path: `${YEAR_CURRENT}/orphan/reclaimed-1.jpg`,
      deleted_at: '2026-05-01T14:05:00.000Z',
    },
    {
      id: 'q8000000-0000-4000-a000-000000000006',
      purge_run_id: STORAGE.runOrphan,
      bucket: 'evidence',
      object_path: `${YEAR_CURRENT}/orphan/reclaimed-2.jpg`,
      deleted_at: '2026-05-01T14:05:00.000Z',
    },
  ];

  // ---- orphaned uploads ---------------------------------------------------
  // One truly abandoned grant (expired, unconsumed, nothing wrote a
  // byte_size for it, so its bytes stay out of bytes_held) and one still
  // within its window, which must never count as orphaned just because it
  // is unconsumed.
  const uploadGrants = [
    {
      id: 'w0000000-0000-4000-a000-000000000001',
      token: 'storage-fixture-orphan-1',
      event_id: GBM,
      member_id: null,
      client_nonce: null,
      kind: 'shirt_photo',
      bucket_id: 'evidence',
      object_path: `${YEAR_CURRENT}/orphan/never-uploaded-1.jpg`,
      created_at: '2026-08-01T10:00:00.000Z',
      expires_at: '2026-08-01T10:30:00.000Z',
      consumed_at: null,
      reclaimed_at: null,
      purge_run_id: null,
    },
    {
      id: 'w0000000-0000-4000-a000-000000000002',
      token: 'storage-fixture-active-1',
      event_id: GBM,
      member_id: null,
      client_nonce: null,
      kind: 'shirt_photo',
      bucket_id: 'evidence',
      object_path: `${YEAR_CURRENT}/orphan/still-active.jpg`,
      created_at: '2026-08-16T10:00:00.000Z',
      expires_at: '2099-01-01T00:00:00.000Z',
      consumed_at: null,
      reclaimed_at: null,
      purge_run_id: null,
    },
  ];

  // ---- credit already earned, so the preview has something to count --------
  //
  // The requirements screen is worth nothing without real numbers behind it:
  // "45 of 355 would qualify" is the safety rail, and a mock with no approved
  // history would show 0 of 55 whatever anybody typed, which would let a broken
  // preview pass unnoticed.
  //
  // Most members get a strength from their position on the roster, and their
  // credit follows it, because a member who comes to everything comes to
  // everything.
  //
  // One dial is not enough on its own. It makes every threshold cut the roster
  // in the same place, so no single threshold is ever the one holding anybody
  // back, and moving one alone cannot move the count. The NEARLY cohort breaks
  // that: strong everywhere, short on GBMs, and nowhere near the dial.

  const historyEvents = [];
  const addHistory = (title, categoryId, index, mode = 'fixed') => {
    const id = `h0000000-0000-4000-a000-${String(historyEvents.length + 1).padStart(12, '0')}`;
    const firstTimedEvent = historyEvents.length === 0;
    historyEvents.push({
      id,
      academic_year_id: YEAR_CURRENT,
      title: `${title} ${index}`,
      occurred_on: '2026-08-05',
      starts_at: firstTimedEvent ? '2026-08-05T22:00:00.000Z' : null,
      ends_at: firstTimedEvent ? '2026-08-05T23:30:00.000Z' : null,
      is_published: true,
      category_id: categoryId,
      credit_mode: mode,
    });
    return id;
  };

  const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.slug, c.id]));

  const gbmEvents = Array.from({ length: 12 }, (_, i) => addHistory('GBM', CAT.gbms, i + 1));
  const socialEvents = Array.from({ length: 9 }, (_, i) => addHistory('Social', CAT.socials, i + 1));
  const tablingEvents = Array.from({ length: 3 }, (_, i) => addHistory('Tabling', CAT.tabling, i + 1));
  const volunteeringEvent = addHistory('Volunteering', CAT.volunteering, 1, 'from_submission');
  const journalEvent = addHistory('Journal Club', CAT['journal-club'], 1);
  const speakingEvent = addHistory('Media Speaking', CAT['media-speaking'], 1);
  const postEvent = addHistory('PDSA Post', CAT['pdsa-post'], 1);
  const writingEvent = addHistory('Media Writing', CAT['media-writing'], 1);

  // ---- the two events the member's own history has to treat differently ----
  //
  // Neither carries an attendance record, so no board figure, queue count or
  // preview total moves because they exist. They are here for
  // portal_attendance() (migration 23), which has two states nothing else in
  // these fixtures produces:
  //
  //   the draft   not published, so no member may see it at all. A history
  //               that forgot is_published would show the club an event its
  //               officers have not finished writing
  //   the future  scheduled and not yet held, which has to read "Upcoming"
  //               rather than sit blank among the events they did not attend
  //
  // The future one's date is computed rather than written down. "Has not
  // happened yet" is a fact about today, not about a string, and a date typed
  // into a fixture stops being in the future on a morning nobody is watching.
  const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const portalEvents = [
    {
      id: 'e0000000-0000-4000-a000-00000000000d',
      academic_year_id: YEAR_CURRENT,
      title: 'Draft Workshop',
      occurred_on: '2026-08-12',
      starts_at: null,
      ends_at: null,
      is_published: false,
      // Created "now" (fixture load time) rather than the fixed 2026-08-01
      // every other event defaults to: fn_event_release_at's second term is
      // always the next Monday strictly AFTER created_at, so anchoring here
      // on load time is what keeps this event queued no matter how long ago
      // 2026-08-12 has since passed in real time. A fixed past created_at
      // would eventually let the Monday drop release it, which would break
      // the "no member may see it at all" property this fixture exists for.
      created_at: new Date().toISOString(),
      category_id: CATEGORIES[0].id,
    },
    {
      id: 'e0000000-0000-4000-a000-00000000000e',
      academic_year_id: YEAR_CURRENT,
      title: 'Field Day',
      occurred_on: future,
      starts_at: null,
      ends_at: null,
      is_published: true,
      category_id: CATEGORIES[2].id,
    },
  ];

  // ---- the events page: the ways an event is queued or visible, and the one
  // way it is not (docs/05-events-page.md) -------------------------------
  //
  //   visible, by hand      is_published true, shows up on /events today
  //   visible, by the drop  is_published FALSE but is_visible true: the
  //                         Monday release already happened on its own.
  //                         This is the ordinary steady state for most
  //                         events (hardly any are ever published by hand),
  //                         and the admin card has to read exactly like the
  //                         by-hand case: Published, solid border, no
  //                         Unpublish button unless it would actually take
  //                         effect (see eventPublishStatus() in
  //                         web/src/events-model.js).
  //   queued, future drop   not published, not yet visible; its Monday
  //                         release has not happened yet
  //   queued, publishes
  //   after the event       not published, not yet visible, and created
  //                         late enough that its Monday release lands after
  //                         its own date; the admin list has to warn about
  //                         this rather than silently sitting on it forever
  //
  // Every date but the auto-released one is computed off Date.now(), for the
  // same reason `future` above is: a fixture that typed a literal date stops
  // being "in two weeks" the day nobody is watching it. The auto-released
  // fixture needs the opposite: a created_at fixed far enough in the past
  // that its own first-Monday-after-creation has already passed, which is
  // exactly what lets fn_event_release_at's second term stop blocking the
  // release. Anchoring that one on load time (as e0000000-...ea2 above does,
  // deliberately, to STAY queued) would make it flip between queued and
  // released depending on what day the suite happens to run.
  const daysFromNow = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const eventsPageEvents = [
    {
      id: 'e0000000-0000-4000-a000-000000000ea1',
      academic_year_id: YEAR_CURRENT,
      title: 'Test Events Page Visible',
      occurred_on: daysFromNow(14),
      starts_at: null,
      ends_at: null,
      is_published: true,
      location: 'Chemistry Building Room 101',
      attire: 'Business casual',
      signup: 'https://forms.example.com/events-page-visible',
      description: 'A public description of what to expect at this event.',
    },
    {
      id: 'e0000000-0000-4000-a000-000000000ea2',
      academic_year_id: YEAR_CURRENT,
      title: 'Test Events Page Queued Future Drop',
      occurred_on: daysFromNow(90),
      starts_at: null,
      ends_at: null,
      is_published: false,
      created_at: new Date().toISOString(),
      location: null,
      attire: null,
      signup: 'Sign up at GBM',
      description: null,
    },
    {
      id: 'e0000000-0000-4000-a000-000000000ea3',
      academic_year_id: YEAR_CURRENT,
      title: 'Test Events Page Publishes After Event',
      // Close enough that the very next Monday from "now" (created_at, also
      // now) falls after the event itself: the warn case from
      // docs/05-events-page.md ("Not visible / Publishes after the event").
      occurred_on: daysFromNow(2),
      starts_at: null,
      ends_at: null,
      is_published: false,
      created_at: new Date().toISOString(),
      location: 'TBD',
      attire: null,
      signup: null,
      description: null,
    },
    {
      id: 'e0000000-0000-4000-a000-000000000ea4',
      academic_year_id: YEAR_CURRENT,
      title: 'Test Events Page Auto Released',
      // occurred_on within the next two weeks makes term A (the fairness
      // window) fall in the past; a fixed, long-past created_at makes term B
      // (the first Monday after creation) fall in the past too. Both terms
      // past means release_at itself is past, so is_visible reads true from
      // the Monday drop alone, with is_published left false throughout.
      occurred_on: daysFromNow(3),
      starts_at: null,
      ends_at: null,
      is_published: false,
      created_at: '2026-08-01T12:00:00.000Z',
      location: null,
      attire: null,
      signup: null,
      description: null,
    },
  ];

  // ---- sign-ups (docs/09-event-signups.md) ---------------------------------
  // A full members-only clinic with a waitlist, released yesterday so it wears
  // the New ribbon, and an open GBM with a handful of guests.
  const etAt = (date, hour) => {
    const probe = new Date(`${date}T12:00:00Z`);
    const offset = probe.toLocaleString('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })
      .match(/GMT([+-]\d+)/)?.[1] ?? '-4';
    return new Date(`${date}T${String(hour).padStart(2, '0')}:00:00${offset.startsWith('-') ? '-' : '+'}${offset.replace(/[+-]/, '').padStart(2, '0')}:00`).toISOString();
  };
  const clinicDate = daysFromNow(6);
  const gbmDate = daysFromNow(9);
  const sutureDate = daysFromNow(-4);
  const CLINICAL = 'c0000000-0000-4000-a000-000000000010';
  const signupEvents = [
    {
      id: 'e0000000-0000-4000-a000-000000000ea5',
      academic_year_id: YEAR_CURRENT,
      title: 'Clinical Workshop: Crown Prep',
      occurred_on: clinicDate,
      starts_at: etAt(clinicDate, 18),
      ends_at: etAt(clinicDate, 20),
      is_published: true,
      published_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
      location: 'HPA II, Room 108',
      attire: 'Scrubs',
      description: 'Hands-on crown preparation on typodonts with UCF dental residents.',
      members_only: true,
      signups_enabled: true,
      signup_capacity: 20,
      category_id: CATEGORIES[3].id,
    },
    {
      id: 'e0000000-0000-4000-a000-000000000ea6',
      academic_year_id: YEAR_CURRENT,
      title: 'GBM 4: Residency Panel',
      occurred_on: gbmDate,
      starts_at: etAt(gbmDate, 19),
      ends_at: etAt(gbmDate, 20),
      is_published: true,
      published_at: '2026-08-01T12:00:00.000Z',
      location: 'Student Union, Key West Ballroom',
      attire: 'Casual',
      description: 'Residents from four specialties on how they matched.',
      members_only: false,
      signups_enabled: true,
      signup_capacity: null,
      category_id: CATEGORIES[0].id,
    },
    // Already happened, with a no-show penalty past its grace period.
    {
      id: 'e0000000-0000-4000-a000-000000000ea7',
      academic_year_id: YEAR_CURRENT,
      title: 'Clinical Workshop: Suture Techniques',
      occurred_on: sutureDate,
      starts_at: etAt(sutureDate, 18),
      ends_at: etAt(sutureDate, 20),
      is_published: true,
      location: 'HPA II, Room 108',
      attire: 'Scrubs',
      members_only: true,
      signups_enabled: true,
      signup_capacity: 8,
      category_id: CLINICAL,
    },
  ];
  // The clinical workshops' rule: 1 Clinical Workshops point, 2 days after.
  const noshowPenalties = [
    { event_id: signupEvents[0].id, category_id: CLINICAL, points: 1, grace_days: 2 },
    { event_id: signupEvents[2].id, category_id: CLINICAL, points: 1, grace_days: 2 },
  ];
  const Q = (n) => `q5000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
  const signupQuestions = [
    { id: Q(1), event_id: signupEvents[0].id, position: 1, kind: 'single_choice', prompt: 'Year', is_required: true, options: ['Freshman', 'Sophomore', 'Junior', 'Senior'] },
    { id: Q(2), event_id: signupEvents[0].id, position: 2, kind: 'single_choice', prompt: 'Scrub size', is_required: true, options: ['XS', 'S', 'M', 'L', 'XL'] },
    { id: Q(3), event_id: signupEvents[0].id, position: 3, kind: 'short_text', prompt: 'Phone number', is_required: true, options: [] },
    { id: Q(4), event_id: signupEvents[0].id, position: 4, kind: 'long_text', prompt: 'Anything we should know', is_required: false, options: [] },
    { id: Q(5), event_id: signupEvents[1].id, position: 1, kind: 'multi_choice', prompt: 'Specialties you want to hear from', is_required: false, options: ['Ortho', 'Endo', 'OMFS', 'Pedo'] },
  ];
  const years = ['Freshman', 'Sophomore', 'Junior', 'Senior'];
  const sizes = ['XS', 'S', 'M', 'L', 'XL'];
  const signupRows = [];
  const signupMembers = members.filter((m) => m.id.startsWith('m1000000'));
  signupMembers.slice(0, 22).forEach((member, index) => {
    const at = new Date(Date.now() - (30 - index) * 60 * 60 * 1000).toISOString();
    signupRows.push({
      id: `s5000000-0000-4000-a000-${String(index + 1).padStart(12, '0')}`,
      event_id: signupEvents[0].id,
      member_id: member.id,
      name: member.display_name,
      email: member.email,
      answers: {
        [Q(1)]: years[index % 4],
        [Q(2)]: sizes[index % 5],
        [Q(3)]: `407-555-${String(1000 + index * 37).slice(-4)}`,
        ...(index % 6 === 0 ? { [Q(4)]: 'Left-handed, needs a left-handed station' } : {}),
      },
      // Emailed yesterday: most confirmed, two still to reply, one dropped.
      status: index < 17 ? 'confirmed' : 'held',
      created_at: at,
      emailed_at: new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString(),
      confirm_by: index === 21
        ? new Date(Date.now() - 60 * 60 * 1000).toISOString()
        : new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(),
      confirmed_at: index < 17 ? at : null,
      cancelled_at: null,
      cancelled_by: null,
    });
  });
  [['Riley Chen', 'riley.chen@gmail.com', ['Ortho', 'OMFS']], ['Sam Patel', 'sam.patel@gmail.com', []],
   ['Jordan Brooks', 'jbrooks@gmail.com', ['Endo']]].forEach(([name, email, picks], index) => {
    const at = new Date(Date.now() - (10 - index) * 60 * 60 * 1000).toISOString();
    signupRows.push({
      id: `s5000000-0000-4000-a000-${String(100 + index).padStart(12, '0')}`,
      event_id: signupEvents[1].id,
      member_id: null,
      name,
      email,
      answers: picks.length ? { [Q(5)]: picks } : {},
      status: 'held',
      created_at: at,
      emailed_at: null,
      confirm_by: null,
      confirmed_at: null,
      cancelled_at: null,
      cancelled_by: null,
    });
  });

  // The suture workshop: six confirmed, four came, two did not and lose the
  // point.
  const sutureMembers = signupMembers.slice(22, 28);
  sutureMembers.forEach((member, index) => {
    const at = new Date(Date.now() - (8 * 24 - index) * 60 * 60 * 1000).toISOString();
    signupRows.push({
      id: `s5000000-0000-4000-a000-${String(200 + index).padStart(12, '0')}`,
      event_id: signupEvents[2].id,
      member_id: member.id,
      name: member.display_name,
      email: member.email,
      answers: {},
      status: 'confirmed',
      created_at: at,
      emailed_at: at,
      confirm_by: at,
      confirmed_at: at,
      cancelled_at: null,
      cancelled_by: null,
    });
  });

  let historySeq = 0;
  const approve = (memberId, eventId, value = null) => {
    historySeq += 1;
    attendance.push({
      id: `r2000000-0000-4000-a000-${String(historySeq).padStart(12, '0')}`,
      event_id: eventId,
      member_id: memberId,
      claimed_name: null,
      claimed_email: null,
      status: 'approved',
      source: 'self_checkin',
      submitted_value: value,
      flags: [],
      submitted_at: '2026-08-05T18:00:00.000Z',
      created_at: '2026-08-05T18:00:00.000Z',
      reviewed_by: USERS.officer,
      reviewed_at: '2026-08-05T20:00:00.000Z',
      review_note: null,
    });
  };

  members.forEach((member, index) => {
    if (member.id === notEnrolled.id) return;
    if (member.id.startsWith('m2000000')) return; // the NEARLY cohort, below
    if (member.id === RETURNING[0]) return; // not on this year at all
    const strength = index % 10;

    for (let n = 0; n < strength + 3; n += 1) approve(member.id, gbmEvents[n]);
    for (let n = 0; n < strength; n += 1) approve(member.id, socialEvents[n]);
    for (let n = 0; n < Math.floor(strength / 3); n += 1) approve(member.id, tablingEvents[n]);
    if (strength > 0) approve(member.id, volunteeringEvent, strength * 5);
    if (strength >= 4) approve(member.id, journalEvent);
    if (strength === 3) approve(member.id, speakingEvent);
    if (strength >= 7) approve(member.id, postEvent);
    if (strength >= 5 && strength < 7) approve(member.id, writingEvent);
  });

  // The suture workshop's attendance: four came. A pending record would join
  // the review queue, whose counts the admin checks pin exactly.
  sutureMembers.slice(0, 4).forEach((member) => approve(member.id, signupEvents[2].id));

  // One penalty given by hand, on the first member who missed the workshop.
  const memberPenalties = [
    {
      id: 'p6000000-0000-4000-a000-000000000001',
      member_id: sutureMembers[4].id,
      academic_year_id: YEAR_CURRENT,
      category_id: CATEGORIES[0].id,
      points: 1,
      reason: 'Left GBM 3 before the vote',
      occurred_on: daysFromNow(-10),
      created_by: USERS.officer,
      created_at: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString(),
      removed_at: null,
      removed_by: null,
    },
  ];

  /*
    The NEARLY cohort. Every number here is chosen against a threshold in the
    published set below, so changing one without the other makes them pointless
    rather than merely different:

      GBMs          5   under the 9 the rule asks for, over the 3 it is lowered
                        to. This is the straddle, and the only one.
      Socials       6   exactly the 6 the rule asks for.
      Tabling       2   exactly the 2 the rule asks for.
      Volunteering 30   over the 25 the rule asks for.
      Journal Club  1   carries Speaking, which asks for 1.
      PDSA Post     1   carries Writing, which asks for 1.
  */
  for (const member of members.filter((m) => m.id.startsWith('m2000000'))) {
    for (let n = 0; n < 5; n += 1) approve(member.id, gbmEvents[n]);
    for (let n = 0; n < 6; n += 1) approve(member.id, socialEvents[n]);
    for (let n = 0; n < 2; n += 1) approve(member.id, tablingEvents[n]);
    approve(member.id, volunteeringEvent, 30);
    approve(member.id, journalEvent);
    approve(member.id, postEvent);
  }

  // ---- the rules themselves -----------------------------------------------

  const sets = [
    {
      id: SET_CURRENT,
      academic_year_id: YEAR_CURRENT,
      name: 'Honorary Member',
      version: 1,
      status: 'published',
      root_node_id: NODES.root,
      published_at: '2026-08-01T12:00:00.000Z',
      created_at: '2026-08-01T12:00:00.000Z',
    },
    {
      id: SET_PAST,
      academic_year_id: YEAR_PAST,
      name: 'Honorary Member',
      version: 1,
      status: 'published',
      root_node_id: NODES.pastRoot,
      published_at: '2025-08-01T12:00:00.000Z',
      created_at: '2025-08-01T12:00:00.000Z',
    },
  ];

  const nodes = [];
  const nodeCategories = [];
  const addNode = (id, setId, parentId, type, label, order, extra = {}) => {
    nodes.push({
      id,
      requirement_set_id: setId,
      parent_id: parentId,
      type,
      label,
      sort_order: order,
      min_children_passing: null,
      min_value: null,
      term_id: null,
      ...extra,
    });
    return id;
  };
  const measures = (nodeId, ...categoryIds) => {
    for (const categoryId of categoryIds) nodeCategories.push({ node_id: nodeId, category_id: categoryId });
  };

  addNode(NODES.root, SET_CURRENT, null, 'group', 'Honorary Member', 0);
  addNode(NODES.gbms, SET_CURRENT, NODES.root, 'threshold', 'GBMs', 10, { min_value: 9 });
  measures(NODES.gbms, CAT.gbms);
  addNode(NODES.volunteering, SET_CURRENT, NODES.root, 'threshold', 'Volunteering', 20, { min_value: 25 });
  measures(NODES.volunteering, CAT.volunteering);
  addNode(NODES.socials, SET_CURRENT, NODES.root, 'threshold', 'Socials', 30, { min_value: 6 });
  measures(NODES.socials, CAT.socials);
  addNode(NODES.tabling, SET_CURRENT, NODES.root, 'threshold', 'Tabling', 40, { min_value: 2 });
  measures(NODES.tabling, CAT.tabling);
  addNode(NODES.editorial, SET_CURRENT, NODES.root, 'group', 'Editorial Points', 50);
  // The compound editorial rule: two categories under one requirement.
  addNode(NODES.speaking, SET_CURRENT, NODES.editorial, 'threshold', 'Speaking', 10, { min_value: 1 });
  measures(NODES.speaking, CAT['journal-club'], CAT['media-speaking']);
  addNode(NODES.writing, SET_CURRENT, NODES.editorial, 'threshold', 'Writing', 20, { min_value: 1 });
  measures(NODES.writing, CAT['pdsa-post'], CAT['media-writing']);

  // Last year, deliberately shorter, so a copy of it is visibly a copy.
  addNode(NODES.pastRoot, SET_PAST, null, 'group', 'Honorary Member', 0);
  addNode(NODES.pastGbms, SET_PAST, NODES.pastRoot, 'threshold', 'GBMs', 10, { min_value: 8 });
  measures(NODES.pastGbms, CAT.gbms);
  addNode(NODES.pastSocials, SET_PAST, NODES.pastRoot, 'threshold', 'Socials', 20, { min_value: 5 });
  measures(NODES.pastSocials, CAT.socials);

  return {
    academic_years: [
      { id: YEAR_CURRENT, label: '2026-2027', starts_on: '2026-08-01', ends_on: '2027-05-31', is_current: true },
      { id: YEAR_PAST, label: '2025-2026', starts_on: '2025-08-01', ends_on: '2026-05-31', is_current: false },
    ],
    terms: TERMS.map((t) => ({ ...t })),
    categories: CATEGORIES.map((c) => ({ archived_at: null, ...c })),
    // checkin_token is NOT NULL UNIQUE on the real table, so every event here
    // gets one, the way a database default would: derived from the event's
    // own id, which is already unique. Without this, opening the events
    // screen's QR code for any seeded event (as opposed to one created fresh
    // through the screen itself, which does mint its own) encodes a URL
    // ending "?e=null" and nothing scans it.
    events: [
      ...EVENTS.map((e) => ({ ...e })),
      ...historyEvents.map(({ category_id, credit_mode, ...event }) => event),
      ...portalEvents.map(({ category_id, ...event }) => event),
      ...storageEvents,
      ...eventsPageEvents,
      ...signupEvents.map(({ category_id, ...event }) => event),
    ].map((event) => ({
      config_version: 1,
      term_id: null,
      notes: null,
      location: null,
      attire: null,
      signup: null,
      description: null,
      review_policy: 'manual_review',
      checkin_opens_at: null,
      checkin_closes_at: null,
      token_rotated_at: null,
      created_by: null,
      created_at: '2026-08-01T12:00:00.000Z',
      // Migration 29's default: a fixture event is already-published history
      // unless the row below says otherwise.
      is_published: true,
      // Migration 30's defaults.
      members_only: false,
      signups_enabled: false,
      signup_capacity: null,
      signup_closes_at: null,
      signup_email_days_before: 2,
      signup_email_time: '18:00',
      signup_confirm_hours: 24,
      signup_email_subject: null,
      signup_email_body: null,
      published_at: null,
      ...event,
      checkin_token: event.checkin_token ?? CHECKIN_TOKENS[event.id] ?? `tok-${event.id.slice(-12)}`,
    })),
    event_categories: [
      ...EVENT_CATEGORIES.map((ec) => ({ ...ec })),
      ...historyEvents.map((event) => ({
        event_id: event.id,
        category_id: event.category_id,
        credit_mode: event.credit_mode,
        fixed_credit: 1,
      })),
      ...portalEvents.map((event) => ({
        event_id: event.id,
        category_id: event.category_id,
        credit_mode: 'fixed',
        fixed_credit: 1,
      })),
      ...signupEvents.map((event) => ({
        event_id: event.id,
        category_id: event.category_id,
        credit_mode: 'fixed',
        fixed_credit: 1,
      })),
    ],
    event_evidence_requirements: EVENT_EVIDENCE.map((row) => ({ ...row })),
    event_signup_questions: signupQuestions,
    event_signups: signupRows,
    event_noshow_penalties: noshowPenalties,
    member_penalties: memberPenalties,
    requirement_sets: sets,
    requirement_nodes: nodes,
    requirement_node_categories: nodeCategories,
    members,
    member_enrollments: enrollments,
    profiles: [],
    member_claims: [],
    attendance_records: attendance,
    attendance_evidence: evidence,
    // Written by merge_members(), read by nothing on screen yet. It is the
    // record that a merge happened and who did it, and the mock keeps it for
    // the same reason the schema does.
    member_merges: [],
    // "Not a duplicate", remembered. Without this the same pair asks again on
    // the next load, which is the behaviour the officer just said no to.
    duplicate_dismissals: [],
    audit_log: [],
    // The storage screen. Defaults match
    // supabase/migrations/20260811100800_ops_tables.sql exactly, so a
    // retention change made here is the same edit an admin would make there.
    app_settings: [
      { key: 'evidence_retention_months', value: 12, updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      { key: 'storage_warn_percent', value: 75, updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      { key: 'storage_quota_bytes', value: 1073741824, updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      { key: 'events_auto_publish', value: true, updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      // Migration 31: the Member Calendar, connected, and the email job running.
      { key: 'google_calendar_id', value: 'c_8f2k1pdsa2026@group.calendar.google.com', updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      { key: 'google_calendar_enabled', value: true, updated_by: null, updated_at: '2026-08-01T00:00:00.000Z' },
      {
        key: 'calendar_status',
        value: {
          ok: true,
          enabled: true,
          service_email: 'pdsa-calendar@pdsa-points.iam.gserviceaccount.com',
          calendar_id: 'c_8f2k1pdsa2026@group.calendar.google.com',
          calendar_name: 'Member Calendar 2026-2027',
          posted: 0,
          removed: 0,
          checked_at: new Date(Date.now() - 2 * 60 * 1000).toISOString(),
        },
        updated_by: null,
        updated_at: '2026-08-01T00:00:00.000Z',
      },
      {
        key: 'email_status',
        value: { ok: true, from: 'PDSA UCF <events@pdsaucf.com>', sent: 0, failed: 0, checked_at: new Date(Date.now() - 3 * 60 * 1000).toISOString() },
        updated_by: null,
        updated_at: '2026-08-01T00:00:00.000Z',
      },
    ],
    purge_runs: purgeRuns,
    purge_run_objects: purgeRunObjects,
    evidence_upload_grants: uploadGrants,
  };
}

export const IDS = {
  YEAR_CURRENT,
  YEAR_PAST,
  USERS,
  EVENT_GBM: EVENTS[0].id,
  EVENT_SOAP: EVENTS[1].id,
  EVENT_GKAS: EVENTS[2].id,
  EVENT_LAST_YEAR: EVENTS[3].id,
  EVENT_TWO_CATEGORIES: EVENTS[4].id,
  MEMBER_ABIGAIL: 'm0000000-0000-4000-a000-000000000001',
  MEMBER_ABBY: 'm0000000-0000-4000-a000-000000000002',
  MEMBER_PRIYA: 'm0000000-0000-4000-a000-000000000005',
  MEMBER_AARON: 'm0000000-0000-4000-a000-000000000004',
  MEMBER_ETHAN: 'm0000000-0000-4000-a000-00000000000c',
  MEMBER_RETURNING: RETURNING[0],
  RETRO_MEMBER: RETRO.member,
  RETRO_MERGE_LOSER: RETRO.mergeLoser,
  RETRO_MERGE_SURVIVOR: RETRO.mergeSurvivor,
  RETRO_CONFLICT_MEMBER: RETRO.conflictMember,
  RETRO_RECORD,
  IMPORT_RACE,
  RECORD_UNMATCHED_CLOSE: 'r0000000-0000-4000-a000-000000000001',
  RECORD_UNMATCHED_NEW: 'r0000000-0000-4000-a000-000000000002',
  RECORD_DUPLICATE_PHOTO: 'r0000000-0000-4000-a000-000000000003',
  RECORD_MISSING_EVIDENCE: 'r0000000-0000-4000-a000-000000000005',
  RECORD_NOT_ENROLLED: 'r0000000-0000-4000-a000-000000000006',
  RECORD_PREVIOUSLY_REJECTED: 'r0000000-0000-4000-a000-000000000008',
  RECORD_MEMBER_ENTERED_99: 'r1000000-0000-4000-a000-000000000001',
  CLAIM_WITH_NAME: 'k0000000-0000-4000-a000-000000000001',
  CLAIM_WITHOUT_NAME: 'k0000000-0000-4000-a000-000000000002',

  SET_CURRENT,
  SET_PAST,
  NODES,
  CATEGORY_GBMS: 'c0000000-0000-4000-a000-000000000001',
  CATEGORY_VOLUNTEERING: 'c0000000-0000-4000-a000-000000000002',
  CATEGORY_SOCIALS: 'c0000000-0000-4000-a000-000000000005',
  CATEGORY_JOURNAL_CLUB: 'c0000000-0000-4000-a000-00000000000a',
  CATEGORY_MEDIA_SPEAKING: 'c0000000-0000-4000-a000-00000000000c',
  CATEGORY_LAST_YEAR_ONLY: 'c0000000-0000-4000-a000-00000000000e',
  CATEGORY_UNUSED: 'c0000000-0000-4000-a000-00000000000f',
  CATEGORY_RETIRED: 'c0000000-0000-4000-a000-0000000000ff',

  STORAGE: {
    ...STORAGE,
    MEMBER_DANIEL: 'm0000000-0000-4000-a000-00000000000a',
    MEMBER_JONATHAN: 'm0000000-0000-4000-a000-000000000008',
    MEMBER_LEAH: 'm0000000-0000-4000-a000-000000000009',
    MEMBER_CATHERINE: 'm0000000-0000-4000-a000-000000000003',
    MEMBER_GRACE: 'm0000000-0000-4000-a000-00000000000b',
    RECORD_OLD_A_1: 's1000000-0000-4000-a000-000000000001',
    RECORD_OLD_A_2: 's1000000-0000-4000-a000-000000000002',
    RECORD_OLD_A_PURGED: 's1000000-0000-4000-a000-000000000003',
    RECORD_OLD_B: 's1000000-0000-4000-a000-000000000004',
    RECORD_REJECTED: 's1000000-0000-4000-a000-000000000005',
    RECORD_PENDING: 's1000000-0000-4000-a000-000000000006',
    RECORD_RECENT: 's1000000-0000-4000-a000-000000000007',
    UPLOAD_GRANT_ORPHAN: 'w0000000-0000-4000-a000-000000000001',
    UPLOAD_GRANT_ACTIVE: 'w0000000-0000-4000-a000-000000000002',
  },
};
