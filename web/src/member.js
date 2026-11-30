// One member, in full.
//
// This is the screen that answers "I think I am missing a GBM", which is the
// email an officer gets every week and which the spreadsheet could only answer
// by scrolling sideways through thirteen tabs. So it carries three things and
// no decoration:
//
//   progress    every category, its total and the target it is measured
//               against
//   checklist   the Honorary rule, requirement by requirement, with the verdict
//               on each. Read from fn_member_requirement_status(), which is the
//               same function v_member_status uses for is_honorary, so the
//               checklist and the star on the board can never disagree
//   records     every attendance record for the year: what it was for, when,
//               what credit it carried, where it came from, and its status,
//               and every penalty beside them (docs/11-penalties.md)
//
// AND ONE WRITE. An officer can add a record by hand, because that is how the
// spreadsheet workflow actually operated: somebody says "I was there, I signed
// the sheet", and an officer puts it in. add_officer_attendance() files the row
// pending and passes it through review_records() in the same database
// transaction. The reviewer stamp, audit row and approval refusal cannot be
// separated by a dropped connection. Invariant 6 holds because the officer
// pressing Add is the person approving it.

import { select, patch, callRpc } from './rest.js';
import { buildTree, flatten } from './requirement-model.js';
import { firstJoinedOn } from './joined.js';
import { createCandidatePicker } from './retro.js';
import { $, h, announce, setHidden, plural, shortDate, monthYear } from './ui.js';

// What the source column says, in an officer's words rather than the enum's.
// The first three match the wording review.js already uses.
const SOURCE = {
  self_checkin: 'Scanned',
  officer_entry: 'Added by an officer',
  import: 'Imported',
  member_request: 'Member portal',
};

const STATUS = {
  approved: 'Approved',
  pending: 'Pending',
  rejected: 'Declined',
};

const RECORD_SELECT = [
  'id',
  'status',
  'source',
  'submitted_value',
  'submitted_at',
  'reviewed_by',
  'reviewed_at',
  'review_note',
  'events!inner(id,title,occurred_on,academic_year_id,event_categories(credit_mode,fixed_credit,categories(id,name)))',
].join(',');

export function createMember(ctx) {
  const el = {
    panel: $('panel-member'),
    loading: $('loading-member'),
    body: $('member-body'),
    back: $('member-back'),
    name: $('member-name'),
    meta: $('member-meta'),
    points: $('member-points'),
    honorary: $('member-honorary'),
    edit: $('member-edit'),
    progress: $('member-progress'),
    checklist: $('member-checklist'),
    checklistNote: $('member-checklist-note'),
    records: $('member-records'),
    recordsCount: $('member-records-count'),
    addRecord: $('member-add-record'),
    addPenalty: $('member-add-penalty'),
    penaltyDialog: $('penalty-dialog'),
    penaltyForm: $('penalty-form'),
    penaltyWho: $('penalty-who'),
    penaltyPoints: $('penalty-points'),
    penaltyCategory: $('penalty-category'),
    penaltyReason: $('penalty-reason'),
    penaltyError: $('penalty-error'),
    remove: $('member-remove'),
    needs: $('member-needs'),
    recordsFilter: $('member-records-filter'),
    retro: $('member-retro'),
    retroBody: $('member-retro-body'),
    recordDialog: $('record-dialog'),
    recordForm: $('record-form'),
    recordEvent: $('record-event'),
    recordValue: $('record-value'),
    recordValueField: $('record-value-field'),
    recordValueLabel: $('record-value-label'),
    recordError: $('record-error'),
    editDialog: $('member-edit-dialog'),
    editEmail: $('member-edit-email'),
    editForm: $('member-edit-form'),
    editFirst: $('member-edit-first'),
    editLast: $('member-edit-last'),
    editPreferred: $('member-edit-preferred'),
    editError: $('member-edit-error'),
  };

  const state = {
    memberId: null,
    // Bumped at the top of every load(). A callback that resumes after an
    // await checks its own captured token against this before writing
    // anything to `state` or drawing the screen, so a load an officer has
    // already navigated away from cannot repaint the screen somebody else
    // is now looking at. See load() and loadRetro() below.
    loadToken: 0,
    member: null,
    joined: null,
    status: null,
    categories: [],
    totals: new Map(),
    checklist: [],
    records: [],
    // Manual and no-show penalties, one shape: see penaltyRows().
    penalties: [],
    allCategories: [],
    // The member an open Add penalty dialog was opened for.
    penaltyFor: null,
    recordFilter: 'all',
    // The member an open Add record dialog was opened for. See openRecordDialog().
    recordFor: null,
    enrolledThisYear: false,
    events: [],
    busy: false,
  };

  // Earlier check-ins: a durable section, always available when a member is
  // open, independent of the rest of this screen. See loadRetro() below for
  // why its failure is caught on its own.
  const retro = createCandidatePicker(ctx);

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  async function load(memberId) {
    // Captured before anything async happens, so this call always knows
    // whether it is still the newest one whenever it wakes back up from an
    // await. A newer load() bumps state.loadToken again, which is the only
    // signal this call trusts: comparing against state.memberId instead
    // would miss the case where two different members are opened in
    // quick succession and a third one lands in between.
    const token = ++state.loadToken;
    const targetId = memberId ?? state.memberId;
    state.memberId = targetId;
    if (!targetId) return;

    setHidden(el.loading, false);
    setHidden(el.body, true);

    const yearId = ctx.year.id;

    try {
      const [members, enrollments, categories, statuses, totals, records, manual, noShows] =
        await Promise.all([
          select('members', {
            select: 'id,first_name,last_name,preferred_name,display_name,email,created_at,archived_at,merged_into_id',
            filters: { id: `eq.${state.memberId}` },
            limit: 1,
          }),
          // Every year, not the selected one, because "Joined" is the earliest
          // of them. joined.js says why that has to be the same fact here as
          // on the roster.
          select('member_enrollments', {
            select: 'member_id,academic_year_id,joined_on',
            filters: { member_id: `eq.${state.memberId}` },
          }),
          select('categories', {
            select: 'id,name,sort_order,archived_at',
            order: 'sort_order.asc',
          }),
          select('v_member_status', {
            select: 'member_id,point_total,is_honorary,requirement_set_id',
            filters: { member_id: `eq.${state.memberId}`, academic_year_id: `eq.${yearId}` },
            limit: 1,
          }),
          select('v_member_category_totals', {
            select: 'member_id,category_id,total',
            filters: { member_id: `eq.${state.memberId}`, academic_year_id: `eq.${yearId}` },
          }),
          select('attendance_records', {
            select: RECORD_SELECT,
            filters: {
              member_id: `eq.${state.memberId}`,
              'events.academic_year_id': `eq.${yearId}`,
            },
          }),
          select('member_penalties', {
            select: 'id,points,reason,occurred_on,category_id',
            filters: {
              member_id: `eq.${state.memberId}`,
              academic_year_id: `eq.${yearId}`,
              removed_at: 'is.null',
            },
          }),
          select('v_noshow_penalties', {
            select: 'signup_id,event_id,category_id,points,applies_at,penalty_waived_at',
            filters: { member_id: `eq.${state.memberId}`, academic_year_id: `eq.${yearId}` },
          }),
        ]);

      // The events no-shows came from, by title. Usually already among the
      // records' events; fetched only when one is not.
      const titles = new Map(records.map((record) => [record.events?.id, record.events]));
      const missing = [...new Set(noShows.map((row) => row.event_id))].filter((id) => !titles.has(id));
      if (missing.length) {
        const events = await select('events', {
          select: 'id,title,occurred_on',
          filters: { id: `in.(${missing.join(',')})` },
        });
        for (const event of events) titles.set(event.id, event);
      }

      // A newer load() started and finished (or started and is still going)
      // while this one was waiting on the network. Whatever this call has
      // is stale the moment it arrives, so it writes nothing and draws
      // nothing: the officer is looking at somebody else's screen now.
      if (token !== state.loadToken) return;

      state.member = members[0] ?? null;
      if (!state.member) {
        setHidden(el.loading, true);
        ctx.note('Member removed elsewhere, reload the page', 'warn');
        return;
      }

      // Every year they have ever been on, not the selected one. The read is
      // deliberately unfiltered by year for this: see joined.js.
      state.joined = firstJoinedOn(enrollments, state.member);
      state.enrolledThisYear = enrollments.some((row) => row.academic_year_id === yearId);
      state.status = statuses[0] ?? null;
      state.totals = new Map(totals.map((row) => [row.category_id, Number(row.total ?? 0)]));

      // Newest first: the record somebody is asking about is nearly always the
      // one from last week.
      state.records = records.sort((a, b) =>
        String(b.events?.occurred_on ?? '').localeCompare(String(a.events?.occurred_on ?? '')),
      );

      // Only the categories this member has credit in. The Honorary checklist
      // beside it already lists what the rules measure, met or not.
      state.categories = categories.filter((row) => (state.totals.get(row.id) ?? 0) !== 0);
      state.allCategories = categories;
      state.penalties = penaltyRows(manual, noShows, titles, categories);

      state.checklist = await loadChecklist(state.status?.requirement_set_id ?? null);
      // The checklist RPC is its own await, and a newer load() can just as
      // easily outlive this one while it is in flight.
      if (token !== state.loadToken) return;

      render();
      if (ctx.canManage !== false) await loadRetro(targetId, token);
    } catch (err) {
      // A stale error must not clobber the message strip for whatever load
      // actually won the race.
      if (token !== state.loadToken) return;
      setHidden(el.loading, true);
      ctx.fail(err, () => load());
    }
  }

  /**
   * Earlier check-ins that might belong to this member, in a try/catch of its
   * own rather than inside the Promise.all above. A failure here degrades
   * silently: the section stays hidden and the rest of the member screen,
   * already rendered, is unaffected. Surfacing an error for a section that is
   * a bonus offer rather than a fact about this member would make a routine
   * screen look broken over something the officer never asked to see.
   */
  async function loadRetro(targetId, token) {
    try {
      const rows = await retro.load(targetId);
      // load()'s own await can be outlived by a newer load() too, so the
      // same token guards this section's writes.
      if (token !== state.loadToken) return;
      setHidden(el.retro, rows.length === 0);
    } catch {
      if (token !== state.loadToken) return;
      setHidden(el.retro, true);
    }
  }

  /**
   * The Honorary checklist.
   *
   * fn_member_requirement_status() returns one row per requirement with the
   * value, the target and the verdict already decided. Nothing here re-decides
   * any of it; the tree is rebuilt only so a requirement inside a group is
   * drawn inside that group.
   */
  async function loadChecklist(setId) {
    if (!setId) return [];
    const rows = await callRpc('fn_member_requirement_status', {
      p_member_id: state.memberId,
      p_requirement_set_id: setId,
    });

    // The function already returns them in display order, so position stands in
    // for the sort column the rows do not carry.
    const shaped = (rows ?? []).map((row, index) => ({
      id: row.node_id,
      parent_id: row.parent_id,
      type: row.type,
      label: row.label,
      sort_order: index,
      value: Number(row.value ?? 0),
      target: Number(row.target ?? 0),
      passed: Boolean(row.passed),
    }));

    const { root } = buildTree(shaped);
    return flatten(root);
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------

  const number = (value) => {
    const n = Number(value ?? 0);
    return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2)));
  };

  function render() {
    setHidden(el.loading, true);
    setHidden(el.body, false);

    const member = state.member;
    el.name.textContent = member.display_name;

    el.meta.textContent = [
      state.joined ? `Joined ${monthYear(state.joined)}` : null,
      ctx.year.label,
      member.email ?? 'No email on file',
    ]
      .filter(Boolean)
      .join(', ');

    el.points.textContent = number(state.status?.point_total ?? 0);
    setHidden(el.honorary, !state.status?.is_honorary);
    setHidden(el.edit, ctx.canManage === false);
    setHidden(el.addRecord, ctx.canManage === false);
    // Add penalty stays for every officer, not only the Secretary roles:
    // docs/11-penalties.md.
    setHidden(el.remove, ctx.canManage === false || !state.enrolledThisYear || !ctx.removeFromYear);
    // Hidden until loadRetro() (called right after this) says otherwise, so a
    // section left over from whoever was open before is never shown against
    // this member even for the moment it takes to fetch.
    setHidden(el.retro, true);

    renderNeeds();
    renderProgress();
    renderChecklist();
    renderRecords();
  }

  /**
   * What is still missing, in one line: "Needs 2 Tabling, 1 Writing".
   *
   * Every figure is the evaluator's own value and target. A requirement is
   * listed only when it failed and so did the group it sits in: inside a
   * group that already passed, a failed requirement does not stand between
   * the member and Honorary.
   */
  function renderNeeds() {
    const rows = state.checklist;
    const missing = [];
    if (rows.length && !state.status?.is_honorary) {
      const passed = new Map(rows.map(({ item }) => [item.id, item.passed]));
      for (const { item } of rows.slice(1)) {
        if (item.passed || item.type === 'group') continue;
        if (item.parent_id && passed.get(item.parent_id) === true) continue;
        missing.push(`${number(Math.max(item.target - item.value, 0))} ${item.label}`);
      }
    }
    el.needs.textContent = missing.length ? `Needs ${missing.join(', ')}` : '';
    setHidden(el.needs, missing.length === 0);
  }

  function renderProgress() {
    el.progress.replaceChildren(
      ...state.categories.map((category) => {
        const total = state.totals.get(category.id) ?? 0;
        return h(
          'div',
          { class: 'progress-row' },
          h('span', { class: 'progress-label' }, category.name),
          h('span', { class: 'progress-value' }, number(total)),
        );
      }),
    );
    if (!state.categories.length) {
      el.progress.replaceChildren(h('p', { class: 'muted small' }, 'No credit this year'));
    }
  }

  function renderChecklist() {
    if (!state.checklist.length) {
      setHidden(el.checklistNote, false);
      el.checklistNote.textContent = 'No published requirements for this year';
      el.checklist.replaceChildren();
      return;
    }
    setHidden(el.checklistNote, true);

    // The root is the whole rule, and the star beside the name already says
    // whether it passed, so the list starts underneath it.
    const rows = state.checklist.slice(1);

    el.checklist.replaceChildren(
      ...rows.map(({ item, depth }) =>
        h(
          'li',
          {
            class: 'check-row',
            dataset: { passed: String(item.passed), depth: String(depth) },
          },
          h(
            'span',
            { class: 'check-mark', 'aria-hidden': 'true' },
            item.passed ? '✓' : '✗',
          ),
          h('span', { class: 'check-label' }, item.label),
          // A group's value is how many of its requirements passed, a measured
          // one's is the credit earned. Both read as "x of y", which is why
          // this line does not branch on which kind it is.
          h('span', { class: 'check-figures' }, `${number(item.value)} of ${number(item.target)}`),
          h('span', { class: 'visually-hidden' }, item.passed ? 'Met' : 'Not met'),
        ),
      ),
    );
  }

  const RECORD_FILTERS = [
    ['all', 'All'],
    ['pending', 'Pending'],
    ['rejected', 'Declined'],
    ['penalty', 'Penalties'],
  ];

  /** All, Pending, Declined, Penalties: offered only when there is something to narrow to. */
  function renderRecordFilter() {
    const counts = {
      all: state.records.length + state.penalties.length,
      pending: 0,
      rejected: 0,
      penalty: state.penalties.length,
    };
    for (const record of state.records) {
      if (record.status === 'pending' || record.status === 'rejected') counts[record.status] += 1;
    }
    if (!counts[state.recordFilter]) state.recordFilter = 'all';
    const offered = RECORD_FILTERS.filter(([key]) => key === 'all' || counts[key] > 0);
    setHidden(el.recordsFilter, offered.length < 2);
    el.recordsFilter.replaceChildren(
      ...offered.map(([key, label]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'filter-tab',
            'aria-selected': String(state.recordFilter === key),
            onClick: () => {
              state.recordFilter = key;
              renderRecords();
            },
          },
          label,
          h('span', { class: 'pill' }, String(counts[key])),
        ),
      ),
    );
  }

  function renderRecords() {
    el.recordsCount.textContent = plural(state.records.length, 'record');
    renderRecordFilter();

    if (!state.records.length && !state.penalties.length) {
      el.records.replaceChildren(
        h('tr', {}, h('td', { class: 'muted', colspan: '5' }, 'No records this year')),
      );
      return;
    }

    const filter = state.recordFilter;
    const shown = [
      ...(filter === 'all' || filter === 'penalty' ? state.penalties : []),
      ...(filter === 'penalty' ? [] : state.records.filter((record) => filter === 'all' || record.status === filter)),
    ].sort((a, b) => String(rowDate(b)).localeCompare(String(rowDate(a))));

    el.records.replaceChildren(
      ...shown.map((record) => {
        if (record.kind) return penaltyRow(record);
        const event = record.events ?? {};
        return h(
          'tr',
          { dataset: { record: record.id, status: record.status } },
          h('td', {}, event.title ?? ''),
          h('td', { class: 'record-date' }, shortDate(event.occurred_on)),
          h('td', {}, creditText(record)),
          h('td', {}, SOURCE[record.source] ?? record.source),
          h(
            'td',
            {},
            h('span', { class: 'record-status', dataset: { status: record.status } },
              STATUS[record.status] ?? record.status),
            record.review_note ? h('span', { class: 'record-note' }, record.review_note) : null,
          ),
        );
      }),
    );
  }

  const rowDate = (row) => (row.kind ? row.date : row.events?.occurred_on) ?? '';

  /**
   * Manual penalties and no-show penalties in one shape:
   * { kind, id, title, date, points, category, status } where status is
   * applied, waiting (grace period not over) or waived.
   */
  function penaltyRows(manual, noShows, events, categories) {
    const name = (id) => categories.find((category) => category.id === id)?.name ?? '';
    const today = new Date();
    return [
      ...manual.map((row) => ({
        kind: 'manual',
        id: row.id,
        title: row.reason,
        date: row.occurred_on,
        points: Number(row.points),
        category: name(row.category_id),
        status: 'applied',
      })),
      ...noShows.map((row) => {
        const event = events.get(row.event_id) ?? {};
        return {
          kind: 'no_show',
          id: row.signup_id,
          title: event.title ?? '',
          date: new Date(row.applies_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }),
          points: Number(row.points),
          category: name(row.category_id),
          status: row.penalty_waived_at ? 'waived' : new Date(row.applies_at) <= today ? 'applied' : 'waiting',
        };
      }),
    ];
  }

  const PENALTY_STATUS = { applied: 'Applied', waived: 'Waived' };

  function penaltyRow(penalty) {
    const manual = penalty.kind === 'manual';
    const action = manual
      ? { label: 'Remove', run: () => removePenalty(penalty) }
      : penalty.status === 'applied'
        ? { label: 'Waive', run: () => setWaived(penalty, true) }
        : penalty.status === 'waived'
          ? { label: 'Restore', run: () => setWaived(penalty, false) }
          : null;
    return h(
      'tr',
      { dataset: { penalty: penalty.kind, status: penalty.status } },
      h('td', {}, penalty.title),
      h('td', { class: 'record-date' }, shortDate(penalty.date)),
      h('td', {}, `−${number(penalty.points)} ${penalty.category}`.trim()),
      h('td', {}, manual ? 'Penalty' : 'No-show penalty'),
      h(
        'td',
        {},
        h('span', { class: 'record-status', dataset: { status: penalty.status === 'applied' ? 'penalty' : penalty.status } },
          PENALTY_STATUS[penalty.status] ?? `Applies ${shortDate(penalty.date)}`),
        action
          ? h('button', {
              type: 'button',
              class: 'button button-small record-row-action',
              'aria-label': `${action.label} penalty, ${penalty.title}`,
              disabled: state.busy,
              onClick: action.run,
            }, action.label)
          : null,
      ),
    );
  }

  /** '1 GBMs', '3.5 Volunteering hours', for whatever the event counts toward. */
  function creditText(record) {
    const links = record.events?.event_categories ?? [];
    if (!links.length) return '';
    return links
      .map((link) => {
        const category = link.categories ?? {};
        const credit =
          link.credit_mode === 'fixed'
            ? Number(link.fixed_credit ?? 0)
            : Number(record.submitted_value ?? 0);
        return `${number(credit)} ${category.name ?? ''}`.trim();
      })
      .join(', ');
  }

  // -------------------------------------------------------------------------
  // Adding a record by hand
  // -------------------------------------------------------------------------

  async function openRecordDialog() {
    setHidden(el.recordError, true);
    el.recordValue.value = '';
    // The member this Add record was pressed for. Search or a tab can move the
    // screen to somebody else while the event list below is loading, and the
    // dialog must never open for, or file a record against, that person.
    const memberId = state.memberId;
    const token = state.loadToken;

    if (!state.events.length) {
      try {
        state.events = await select('events', {
          select: 'id,title,occurred_on,event_categories(credit_mode,categories(id,name))',
          filters: { academic_year_id: `eq.${ctx.year.id}` },
          order: 'occurred_on.desc',
        });
      } catch (err) {
        ctx.fail(err, null);
        return;
      }
      if (state.memberId !== memberId || state.loadToken !== token) return;
    }

    const taken = new Set(
      state.records.filter((row) => row.status !== 'rejected').map((row) => row.events?.id),
    );
    const offered = state.events.filter((event) => !taken.has(event.id));

    if (!offered.length) {
      ctx.note('Already has a record for every event this year', 'warn');
      return;
    }

    el.recordEvent.replaceChildren(
      ...offered.map((event) =>
        h('option', { value: event.id }, `${shortDate(event.occurred_on)} ${event.title}`),
      ),
    );
    onEventChosen();
    state.recordFor = memberId;
    el.recordDialog.showModal();
  }

  /**
   * An event that reads a number off the check-in form still needs that number
   * when an officer files it by hand, and the label comes from the category
   * rather than from anything this file knows about hours.
   */
  function onEventChosen() {
    const event = state.events.find((row) => row.id === el.recordEvent.value);
    const link = (event?.event_categories ?? []).find(
      (row) => row.credit_mode === 'from_submission',
    );
    setHidden(el.recordValueField, !link);
    if (link) {
      // The category is the label: there is one unit, and what the number
      // means is named by the category it is credit for.
      el.recordValueLabel.textContent = (link.categories ?? {}).name ?? 'Amount';
    }
  }

  async function addRecord(event) {
    event.preventDefault();
    const eventId = el.recordEvent.value;
    if (!eventId) return;

    const needsValue = !el.recordValueField.hidden;
    const value = Number(el.recordValue.value);
    if (needsValue && (!el.recordValue.value.trim() || !Number.isFinite(value) || value < 0)) {
      el.recordError.textContent = 'Type a number';
      setHidden(el.recordError, false);
      el.recordValue.focus();
      return;
    }
    setHidden(el.recordError, true);
    el.recordDialog.close();

    const memberId = state.recordFor;
    state.recordFor = null;
    if (!memberId || memberId !== state.memberId) return;

    setBusy(true);
    try {
      const created = await callRpc('add_officer_attendance', {
        p_event_id: eventId,
        p_member_ids: [memberId],
        p_submitted_value: needsValue ? value : null,
      });
      if (!Array.isArray(created) || created.length !== 1) throw new Error('nothing came back');

      const said = 'Record added';
      ctx.note(said);
      announce(said);
      await load();
      ctx.onMemberChanged?.();
    } catch (err) {
      ctx.fail(err, null);
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------------
  // Penalties
  // -------------------------------------------------------------------------

  function openPenaltyDialog() {
    setHidden(el.penaltyError, true);
    el.penaltyWho.textContent = `${state.member.display_name}, ${ctx.year.label}`;
    el.penaltyPoints.value = '1';
    el.penaltyReason.value = '';
    const live = state.allCategories.filter((category) => !category.archived_at);
    el.penaltyCategory.replaceChildren(
      ...live.map((category) => h('option', { value: category.id }, category.name)),
    );
    state.penaltyFor = state.memberId;
    el.penaltyDialog.showModal();
    el.penaltyReason.focus();
  }

  async function addPenalty(event) {
    event.preventDefault();
    const points = Number(el.penaltyPoints.value);
    const reason = el.penaltyReason.value.trim();
    const fail = (message, field) => {
      el.penaltyError.textContent = message;
      setHidden(el.penaltyError, false);
      field.focus();
    };
    if (!el.penaltyPoints.value.trim() || !Number.isFinite(points) || points <= 0 || points > 100) {
      return fail('Points must be more than 0 and at most 100', el.penaltyPoints);
    }
    if (!el.penaltyCategory.value) return fail('Pick a category', el.penaltyCategory);
    if (!reason) return fail('Reason required', el.penaltyReason);
    setHidden(el.penaltyError, true);
    el.penaltyDialog.close();

    const memberId = state.penaltyFor;
    state.penaltyFor = null;
    if (!memberId || memberId !== state.memberId) return;

    await write(() => callRpc('add_member_penalty', {
      p_member_id: memberId,
      p_academic_year_id: ctx.year.id,
      p_category_id: el.penaltyCategory.value,
      p_points: points,
      p_reason: reason,
    }), 'Penalty added');
  }

  function removePenalty(penalty) {
    if (!window.confirm(`Remove penalty: ${penalty.title}?`)) return; // copy-ok
    return write(() => callRpc('remove_member_penalty', { p_penalty_id: penalty.id }), 'Penalty removed');
  }

  function setWaived(penalty, waived) {
    return write(
      () => callRpc('set_noshow_penalty_waived', { p_signup_id: penalty.id, p_waived: waived }),
      waived ? 'Penalty waived' : 'Penalty restored',
    );
  }

  async function write(call, said) {
    if (state.busy) return;
    setBusy(true);
    try {
      await call();
      ctx.note(said);
      announce(said);
      await load();
      ctx.onMemberChanged?.();
    } catch (err) {
      ctx.fail(err, null);
    } finally {
      setBusy(false);
    }
  }

  // -------------------------------------------------------------------------
  // Editing the member
  // -------------------------------------------------------------------------

  function openEditDialog() {
    setHidden(el.editError, true);
    el.editFirst.value = state.member.first_name ?? '';
    el.editLast.value = state.member.last_name ?? '';
    el.editPreferred.value = state.member.preferred_name ?? '';
    el.editEmail.value = state.member.email ?? '';
    el.editDialog.showModal();
  }

  async function saveEdit(event) {
    event.preventDefault();
    const first = el.editFirst.value.trim();
    const last = el.editLast.value.trim();
    if (!first || !last) {
      el.editError.textContent = 'First and last name required';
      setHidden(el.editError, false);
      return;
    }
    const email = el.editEmail.value.trim();
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      el.editError.textContent = 'Not an email address';
      setHidden(el.editError, false);
      return;
    }
    setHidden(el.editError, true);
    el.editDialog.close();

    setBusy(true);
    try {
      const rows = await patch(
        'members',
        { id: `eq.${state.memberId}` },
        {
          first_name: first,
          last_name: last,
          preferred_name: el.editPreferred.value.trim() || null,
          email: email || null,
        },
      );
      if (!rows.length) {
        ctx.note('Not saved, reload the page', 'warn');
        return;
      }
      ctx.note('Saved');
      await load();
      ctx.onMemberChanged?.();
    } catch (err) {
      if (err?.code === '23505') ctx.note('Email used by another member', 'warn');
      else ctx.fail(err, null);
    } finally {
      setBusy(false);
    }
  }

  function setBusy(on) {
    state.busy = on;
    el.addRecord.disabled = on;
    el.addPenalty.disabled = on;
    el.edit.disabled = on;
  }

  // -------------------------------------------------------------------------

  function wire() {
    el.retroBody.append(retro.root);
    el.back.addEventListener('click', () => ctx.closeMember());
    el.addRecord.addEventListener('click', openRecordDialog);
    el.addPenalty.addEventListener('click', openPenaltyDialog);
    el.penaltyForm.addEventListener('submit', addPenalty);
    el.edit.addEventListener('click', openEditDialog);
    el.remove.addEventListener('click', () => {
      if (state.member) ctx.removeFromYear?.(state.member, () => ctx.closeMember());
    });
    el.recordEvent.addEventListener('change', onEventChosen);
    el.recordForm.addEventListener('submit', addRecord);
    el.editForm.addEventListener('submit', saveEdit);
    for (const dialog of [el.recordDialog, el.editDialog, el.penaltyDialog]) {
      dialog.querySelector('[data-close]')?.addEventListener('click', () => dialog.close());
    }
  }

  return {
    mount() {
      wire();
    },
    open(memberId) {
      if (memberId !== state.memberId) state.recordFilter = 'all';
      return load(memberId);
    },
    reload: () => load(),
    currentId: () => state.memberId,
  };
}
