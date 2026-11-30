// The events screen: what the QR code on the wall points at.
//
// TWO STATES, ONE PANEL. The list and the form are the same screen: the form
// replaces the list in place rather than opening as a modal, and Cancel or
// Save return to the list. There is no separate route for "new" versus
// "edit"; both use the same form, told apart by whether an event is already
// on screen.
//
// CHECK-IN OPENS THE MOMENT AN EVENT EXISTS. There is no "opens" field
// anywhere below: checkin_opens_at is never written by this screen, which is
// what lets the QR code work the instant an officer presses Save. See
// events-model.js for the reasoning.
//
// review_policy IS NOT ON THIS SCREEN. Every event this screen creates keeps
// review_policy at its default, manual_review: every attendance record is
// approved by a person (invariant 6), and turning that off is not a decision
// this form offers.
//
// is_published IS NOT ON THIS FORM EITHER, on purpose. A new event now
// defaults to queued (docs/05-events-page.md), and publishing is a separate
// action, Publish/Unpublish, on the list card and on the detail toolbar,
// wired to set_event_published() rather than saved through this form's
// save_event() call. A new event dated within two weeks is offered Publish
// right after Save. The other way an event becomes visible needs no
// button at all: every Monday at 8:00 AM America/New_York, a queued event
// dated within the next 14 days drops on its own, gated by the
// events_auto_publish row this screen also reads and writes above the list.
// Both routes land on the same is_visible computed column, which is what the
// Published / Not published pill and the release_at line below are drawn
// from.
//
// Event fields, category links and the photo requirement are saved by one RPC.
// They commit together because changing a category link immediately changes
// the derived points for approved attendance.

import { select, insert, remove, patch, callRpc } from './rest.js';
import { eventsStartupOptions } from './events-contract.js';
import { uniqueSlug } from './category-model.js';
import { nextOrder } from './requirement-model.js';
import { encodeQR, qrToSvgElement, qrDrawToCanvas } from './qr.js';
import { createEventDetail } from './event-detail.js';
import {
  DEFAULT_BODY,
  DEFAULT_SUBJECT,
  PLACEHOLDERS,
  confirmByLabel,
  emailAt,
  penaltyText,
  renderEmail,
} from './signup-email.js';
import {
  EVENT_SORTS,
  EVENT_STATUS_FILTERS,
  EVIDENCE_KINDS,
  categoryTabs,
  defaultPromptFor,
  defaultCloseTime,
  duplicateDraft,
  eventPublishStatus,
  filterEvents,
  sortEvents,
  todayDividerIndex,
  todayInNewYork,
  toDatetimeLocalValue,
  fromDatetimeLocalValue,
  toNewYorkDatetimeLocalValue,
  fromNewYorkDatetimeLocalValue,
  eventStatus,
  parseCredit,
  validateCategoryRows,
  buildCheckinUrl,
  qrFileName,
  releasesAfterEvent,
  releaseAtLabel,
} from './events-model.js';
import { $, h, chevron, moveButton, announce, setHidden, shortDate, plural } from './ui.js';


// Thrown when a write comes back refused. PostgREST answers a write the
// policy turns down with HTTP 200 and an empty array rather than an error, so
// every insert here counts the rows it got back: a screen that does not is
// free to report a category link, or a photo requirement, that the event does
// not actually have.

let rowKeySeq = 0;
const rowKey = () => {
  rowKeySeq += 1;
  return `row-${rowKeySeq}`;
};

// Past events: rows drawn on first open, then added a page at a time.
const PAST_FIRST = 5;
const PAST_STEP = 10;

export function createEvents(ctx) {
  const el = {
    toolbar: $('events-toolbar'),
    count: $('events-count'),
    newButton: $('event-new'),
    search: $('events-search'),
    status: $('events-status'),
    sort: $('events-sort'),
    tabs: $('event-category-tabs'),
    autoPublishToggle: $('events-auto-publish-toggle'),
    autoPublishNote: $('events-auto-publish-note'),
    loading: $('loading-events'),
    empty: $('empty-events'),
    emptyTitle: $('empty-events-title'),
    emptyBody: $('empty-events-body'),
    list: $('event-list'),
    detailView: $('event-detail-view'),
    detailBack: $('event-detail-back'),

    formView: $('event-form-view'),
    form: $('event-form'),
    formTitle: $('event-form-title'),
    error: $('event-error'),
    cancel: $('event-cancel'),
    save: $('event-save'),

    title: $('event-title'),
    date: $('event-date'),
    starts: $('event-starts'),
    ends: $('event-ends'),
    closes: $('event-closes'),
    noClose: $('event-no-close'),
    termField: $('event-term-field'),
    term: $('event-term'),

    location: $('event-location'),
    attire: $('event-attire'),
    signup: $('event-signup'),
    signupLinkField: $('event-signup-link-field'),
    description: $('event-description'),

    membersOnly: $('event-members-only'),
    signupsEnabled: $('event-signups-enabled'),
    signupFields: $('event-signup-fields'),
    signupCapacity: $('event-signup-capacity'),
    signupCloses: $('event-signup-closes'),
    signupQuestions: $('event-signup-questions'),
    signupQuestionAdd: $('event-signup-question-add'),
    emailDays: $('event-signup-email-days'),
    emailTime: $('event-signup-email-time'),
    confirmHours: $('event-signup-confirm-hours'),
    emailWhen: $('event-signup-email-when'),
    emailSubject: $('event-signup-email-subject'),
    emailBody: $('event-signup-email-body'),
    emailPlaceholders: $('event-signup-email-placeholders'),
    emailReset: $('event-signup-email-reset'),
    emailPreviewSubject: $('event-signup-email-preview-subject'),
    emailPreviewBody: $('event-signup-email-preview-body'),
    emailPreviewNotice: $('event-signup-email-preview-notice'),
    penaltyEnabled: $('event-penalty-enabled'),
    penaltyFields: $('event-penalty-fields'),
    penaltyPoints: $('event-penalty-points'),
    penaltyCategory: $('event-penalty-category'),
    penaltyGrace: $('event-penalty-grace'),
    penaltySummary: $('event-penalty-summary'),

    categories: $('event-categories'),
    categoryAdd: $('event-category-add'),

    evidenceRequired: $('event-evidence-required'),
    evidenceFields: $('event-evidence-fields'),
    evidenceKind: $('event-evidence-kind'),
    evidencePrompt: $('event-evidence-prompt'),

    newCategoryDialog: $('event-new-category-dialog'),
    newCategoryForm: $('event-new-category-form'),
    newCategoryName: $('event-new-category-name'),
    newCategoryError: $('event-new-category-error'),

    qrDialog: $('qr-dialog'),
    qrTitle: $('qr-title'),
    qrMeta: $('qr-meta'),
    qrImage: $('qr-image'),
    qrUrl: $('qr-url'),
    qrCopy: $('qr-copy'),
    qrCopyStatus: $('qr-copy-status'),
    qrDownload: $('qr-download'),
    qrPreview: $('qr-preview'),

    publishAfterDialog: $('event-publish-after-dialog'),
    publishAfterForm: $('event-publish-after-form'),
    publishAfterMeta: $('event-publish-after-meta'),
    publishAfterDrop: $('event-publish-after-drop'),
  };

  const state = {
    events: [],
    categories: [],
    categoryLoad: 'loading', // 'loading' | 'ready' | 'error'
    categoryError: null,
    terms: [],
    termLoad: 'loading', // 'loading' | 'ready' | 'error'
    termError: null,
    // The global toggle above the list (app_settings.events_auto_publish).
    // Read alongside the events themselves, because a queued card's status
    // text depends on it: with the drop off, a card must not promise a date
    // that is never coming.
    autoPublishEnabled: true,
    autoPublishBusy: false,
    // The one card whose Publish/Unpublish button is mid-request, so its
    // button (and no other) disables while the write is in flight.
    loaded: false,
    busy: false,

    view: 'list', // 'list' | 'detail' | 'form'
    // The year the screen on display was built for. A load that comes back
    // for a different one is a year change, not a refresh, and everything
    // open has to close. Null until the first load, so opening the screen is
    // never mistaken for a change.
    viewYearId: null,
    // Bumped by every load(). A response whose token is no longer current is
    // dropped rather than written to state: the detail screen's afterChange
    // fires a quiet reload for the year it is on, and the year selector fires
    // a loud one for the year just picked, and those two can land in either
    // order. Without this, the slower older one wins and the list ends up
    // showing one year's events under the other year's selector.
    loadToken: 0,
    // The three list controls. Held here rather than read off the DOM so that
    // a reload after a save lands on the same tab, search and order the
    // officer was looking at rather than resetting the screen under them.
    tab: 'all',
    query: '',
    status: 'all',
    sort: 'date_asc',
    pastExpanded: false,
    // How many past events, counted back from today, have rows in the DOM.
    pastRevealed: PAST_FIRST,
    editingEvent: null, // the row being edited, or the row Save just created
    formReturn: 'list', // where Cancel and Save go back to: 'list' or 'detail'
    // Set only by Duplicate: the fields a new event opens with, copied from
    // an existing one. Cleared the moment the form reads it, so the next New
    // event is blank.
    draft: null,
    categoryRows: [], // [{ key, category_id, credit_mode, fixed_credit }]
    evidence: null, // { kind, prompt } or null for "not required"
    // The sign-up form's questions as edited: { key, id, kind, prompt,
    // required, choices } with choices one per line, as the officer typed.
    signupQuestions: [],
    penaltyCategoryId: '',
    draftSignup: null, // set by Duplicate alongside draft
    closesAutoLinked: true, // whether the close time still tracks the date field
    saveEventId: null, // stable across a failed create, so retry cannot duplicate it
    // Only a deliberate trip from a card into its detail gets a return
    // target. Quiet reloads repaint the list too, but must not move focus.
    detailOriginEventId: null,
    detailReturnReviewEventId: null,
  };

  function syncFormAvailability() {
    const unavailable = state.categoryLoad !== 'ready' || state.termLoad !== 'ready';
    el.newButton.disabled = unavailable;
    el.categoryAdd.disabled = unavailable;
    let label = '';
    if (state.categoryLoad === 'loading') label = 'Categories loading';
    else if (state.categoryLoad === 'error') label = 'Categories unavailable';
    else if (state.termLoad === 'loading') label = 'Terms loading';
    else if (state.termLoad === 'error') label = 'Terms unavailable';
    el.newButton.title = unavailable ? label : '';
    el.categoryAdd.title = unavailable ? label : '';
  }

  // One event's own screen. It owns the attendee list and every write against
  // attendance_records; what it borrows from here is the four things that are
  // this screen's to decide: the form, the QR code, the preview and the copy.
  const detail = createEventDetail(ctx, {
    openForm: (event) => openForm(event),
    openQr: (event) => openQr(event),
    previewCheckin: (event) => previewCheckin(event),
    duplicate: (event) => duplicate(event),
    // Read live rather than captured once: the officer can flip the toggle
    // above the list while an event's own screen is open behind it.
    autoPublishEnabled: () => state.autoPublishEnabled,
    backToList: () => {
      const reviewEventId = state.detailReturnReviewEventId;
      state.detailReturnReviewEventId = null;
      if (reviewEventId) {
        detail.dismiss();
        showList();
        ctx.openReview?.(reviewEventId);
        return;
      }
      showList({ restoreDetailFocus: true });
    },
    // An approve, a decline, a removal or an added member all move the counts
    // on the row behind this screen, and the review queue's badge with them.
    afterChange: async () => {
      await load({ quiet: true });
      ctx.onEventsChanged?.();
    },
  });

  // -------------------------------------------------------------------------
  // Reading
  // -------------------------------------------------------------------------

  /**
   * @param {{quiet?: boolean}} options quiet re-reads without putting the
   *   loading state up, for a refresh that happens underneath a screen the
   *   officer is still working on.
   */
  async function load({ quiet = false } = {}) {
    state.loadToken += 1;
    const token = state.loadToken;
    // The year this request is FOR, captured now. ctx.year is the shell's
    // live value and may have moved on by the time the response lands.
    const yearId = ctx.year.id;
    state.categoryLoad = 'loading';
    state.categoryError = null;
    state.termLoad = 'loading';
    state.termError = null;
    syncFormAvailability();

    // The loading state belongs to the list. Putting it up over the form or
    // an open event replaces what the officer is working on with a spinner.
    if (!quiet && state.view === 'list') {
      setHidden(el.loading, false);
      setHidden(el.empty, true);
      setHidden(el.list, true);
    }
    try {
      const categoriesRequest = select('categories', {
        select: 'id,slug,name,sort_order,archived_at',
        order: 'sort_order.asc',
      }).then(
        (categories) => {
          if (token === state.loadToken) {
            state.categories = categories;
            state.categoryLoad = 'ready';
            syncFormAvailability();
          }
          return categories;
        },
        (err) => {
          if (token === state.loadToken) {
            state.categories = [];
            state.categoryLoad = 'error';
            state.categoryError = err;
            syncFormAvailability();
          }
          throw err;
        },
      );
      const termsRequest = select('terms', {
        select: 'id,label',
        filters: { academic_year_id: `eq.${ctx.year.id}` },
        order: 'starts_on.asc',
      }).then(
        (terms) => {
          if (token === state.loadToken) {
            state.terms = terms;
            state.termLoad = 'ready';
            syncFormAvailability();
          }
          return terms;
        },
        (err) => {
          if (token === state.loadToken) {
            state.terms = [];
            state.termLoad = 'error';
            state.termError = err;
            syncFormAvailability();
          }
          throw err;
        },
      );
      const settingsRequest = select('app_settings', {
        select: 'value',
        filters: { key: 'eq.events_auto_publish' },
        limit: 1,
      }).then(
        (rows) => {
          if (token === state.loadToken) {
            // fn_setting_bool()'s own default (migration 29): the toggle
            // reads as on when nobody has ever written the row.
            state.autoPublishEnabled = rows?.[0] ? Boolean(rows[0].value) : true;
          }
        },
        () => {
          // The list still has to draw without this. Falling back to the
          // server's own default is closer to the truth than refusing the
          // whole screen over one settings row.
          if (token === state.loadToken) state.autoPublishEnabled = true;
        },
      );

      const [eventsResult, categoriesResult, termsResult] = await Promise.allSettled([
        select('events', eventsStartupOptions(ctx.year.id)),
        categoriesRequest,
        termsRequest,
        settingsRequest,
      ]);

      // Superseded while it was in flight. Nothing is written and nothing is
      // drawn: a later load is already on its way or already landed, and the
      // rows in hand may be from a year nobody is looking at any more.
      if (token !== state.loadToken) return;

      let eventsError = eventsResult.status === 'rejected' ? eventsResult.reason : null;
      if (!eventsError) {
        try {
          const events = eventsResult.value;
          const ids = events.map((row) => row.id);
          const [counts, signupCounts] = await Promise.all([loadCounts(ids), loadSignupCounts(ids)]);
          if (token !== state.loadToken) return;
          state.events = events.map((row) => ({
            ...row,
            counts: counts.get(row.id) ?? { approved: 0, pending: 0 },
            signupCounts: signupCounts.get(row.id) ?? { going: 0, waitlist: 0 },
          }));
        } catch (err) {
          eventsError = err;
        }
      }
      if (token !== state.loadToken) return;

      const startupError = eventsError ?? state.categoryError ?? state.termError;
      state.loaded = !startupError;

      // THE YEAR SELECTOR IS GLOBAL, AND THIS SCREEN IS NOT EXEMPT FROM IT.
      // An open event belongs to the year it was opened in, and so does a
      // half-filled form: saving one after the switch would write the event
      // into the year the officer is no longer looking at, because
      // academic_year_id is read at Save and not at New. So both close, and
      // the officer lands on the list for the year they just picked.
      // The backstop. yearChanged() above already took the screen down when
      // the officer used the selector; this catches a year that moved by any
      // other route, and a load that raced one. The note is not repeated here:
      // the caller that knows a form was open is the one that says so.
      const movedYear = state.viewYearId !== null && state.viewYearId !== yearId;
      state.viewYearId = yearId;
      if (movedYear) resetPast();
      if (movedYear && state.view !== 'list') {
        detail.dismiss();
        hideForm();
        state.view = 'list';
      }

      setHidden(el.loading, true);
      renderAutoPublishToggle();
      if (!eventsError) paint();
      if (startupError) {
        ctx.fail(startupError, () => load());
        return;
      }
    } catch (err) {
      if (token !== state.loadToken) return;
      setHidden(el.loading, true);
      ctx.fail(err, () => load());
    }
  }

  /**
   * Redraw whatever is on screen, without changing which of the three states
   * that is.
   *
   * load() is called after a save, after an approve on the detail screen, and
   * whenever the year changes, and only the last of those means "go back to
   * the list". A load that called showList() unconditionally used to close
   * the event an officer was working through the moment they approved
   * somebody on it.
   */
  function paint() {
    if (state.view === 'list') showList();
    // The detail screen and the form each own the screen while they are up,
    // and each one decides for itself when it is finished with it.
  }

  /** One follow-up read for every event's counts, never one request per row. */
  async function loadCounts(eventIds) {
    const counts = new Map();
    if (!eventIds.length) return counts;

    const records = await select('attendance_records', {
      select: 'event_id,status',
      filters: { event_id: `in.(${eventIds.join(',')})`, status: `in.(approved,pending)` },
    });

    for (const record of records) {
      const entry = counts.get(record.event_id) ?? { approved: 0, pending: 0 };
      if (record.status === 'approved') entry.approved += 1;
      else if (record.status === 'pending') entry.pending += 1;
      counts.set(record.event_id, entry);
    }
    return counts;
  }

  /** Going and waitlisted sign-ups per event, from the view that ranks them. */
  async function loadSignupCounts(eventIds) {
    const counts = new Map();
    if (!eventIds.length) return counts;
    const rows = await select('v_event_signups', {
      select: 'event_id,state',
      filters: { event_id: `in.(${eventIds.join(',')})`, state: 'in.(going,waitlist)' },
    });
    for (const row of rows) {
      const entry = counts.get(row.event_id) ?? { going: 0, waitlist: 0 };
      entry[row.state] += 1;
      counts.set(row.event_id, entry);
    }
    return counts;
  }

  // -------------------------------------------------------------------------
  // The global auto-publish toggle
  // -------------------------------------------------------------------------
  // One row above the list, not a per-event checkbox: docs/05-events-page.md
  // says the Monday drop cannot be exempted per event, because an exemptible
  // fairness rule is not one. This is the only place events_auto_publish is
  // read or written.

  function renderAutoPublishToggle() {
    if (!el.autoPublishToggle) return;
    el.autoPublishToggle.checked = state.autoPublishEnabled;
    el.autoPublishToggle.disabled = state.autoPublishBusy;
    // The checkbox label already says WHAT happens; the note's own fact is
    // WHEN, or, off, that nothing will (CLAUDE.md: never repeat information
    // already visible elsewhere in the same component).
    el.autoPublishNote.textContent = state.autoPublishEnabled
      ? 'Next drop Monday, 8:00 AM'
      : 'Hidden events wait for Publish';
  }

  async function changeAutoPublish(enabled) {
    if (state.autoPublishBusy) return;
    state.autoPublishBusy = true;
    renderAutoPublishToggle();
    try {
      const rows = await patch(
        'app_settings',
        { key: 'eq.events_auto_publish' },
        { value: enabled },
      );
      if (!rows.length) {
        ctx.note('Not saved, reload the page', 'warn');
        return;
      }
      state.autoPublishEnabled = enabled;
      const said = enabled ? 'Automatic publishing on' : 'Automatic publishing off';
      ctx.note(said);
      announce(said);
      // Every queued card's status line, and which events count as visible at
      // all, depend on this flag: reload rather than patch the list in place.
      await load();
    } catch (err) {
      ctx.fail(err, null);
    } finally {
      state.autoPublishBusy = false;
      renderAutoPublishToggle();
    }
  }

  // -------------------------------------------------------------------------
  // The list
  // -------------------------------------------------------------------------

  function showList({ restoreDetailFocus = false } = {}) {
    state.view = 'list';
    setHidden(el.formView, true);
    setHidden(el.toolbar, false);
    setHidden(el.newButton, false);
    setHidden(el.detailView, true);

    renderTabs();

    const shown = sortEvents(
      filterEvents(state.events, { tab: state.tab, query: state.query, status: state.status }),
      state.sort,
    );

    el.count.textContent = shown.length ? plural(shown.length, 'event') : '';

    if (!shown.length) {
      // Two different empty states, because they need two different next
      // steps: an officer with no events at all is being asked to make one,
      // and an officer whose filter matched nothing is being told the filter
      // did that rather than the year being empty.
      const filtered = state.events.length > 0;
      el.emptyTitle.textContent = filtered ? 'No events match' : 'No events yet';
      el.emptyBody.textContent = filtered
        ? 'Clear the search or pick another tab'
        : 'Create the first event for this year';
      setHidden(el.empty, false);
      setHidden(el.list, true);
      if (restoreDetailFocus) state.detailOriginEventId = null;
      return;
    }

    setHidden(el.empty, true);
    setHidden(el.list, false);
    const today = todayInNewYork(ctx.now?.() ?? new Date());
    const groupPast = state.tab === 'all' && state.status === 'all'
      && !state.query.trim() && state.sort === 'date_asc';
    const past = groupPast ? shown.filter((event) => event.occurred_on < today) : [];
    const previousToggle = el.list.querySelector('.event-past-toggle');
    const restoreDisclosureFocus = previousToggle && document.activeElement === previousToggle;
    if (restoreDetailFocus && past.some((event) => event.id === state.detailOriginEventId)) {
      state.pastExpanded = true;
      // The row the officer came back from must exist to take focus.
      const fromEnd = past.length - past.findIndex((event) => event.id === state.detailOriginEventId);
      state.pastRevealed = Math.max(state.pastRevealed, fromEnd);
    }
    // Grouped, the list opens on what is coming up and the past sits folded
    // underneath it. Today still heads the upcoming rows: it is where the
    // officer is in the year, and the past rows it would otherwise follow are
    // skipped below, so it lands directly above the first of them.
    const dividerIndex = todayDividerIndex(shown, state.sort, today);
    const children = [];
    shown.forEach((event, index) => {
      if (index === dividerIndex) children.push(renderTodayDivider());
      if (groupPast && event.occurred_on < today) return;
      children.push(renderRow(event));
    });
    if (past.length) children.push(renderPastEvents(past));
    el.list.replaceChildren(...children);
    if (restoreDisclosureFocus) el.list.querySelector('.event-past-toggle')?.focus();

    if (restoreDetailFocus) {
      const originId = state.detailOriginEventId;
      state.detailOriginEventId = null;
      if (!originId) return;
      el.list
        .querySelector(`[data-id="${CSS.escape(String(originId))}"]`)
        ?.querySelector('.event-view')
        ?.focus();
    }
  }

  function resetPast() {
    state.pastExpanded = false;
    state.pastRevealed = PAST_FIRST;
  }

  // Past rows are built only when the group is open, and only the ones nearest
  // today, newest first. Everything older is reached with Show earlier, which
  // sits under the rows so the older ones it adds appear right above it. With a search, a
  // filter or another sort the group is not used at all (see render), so every
  // match is in the list and no cap can hide one.
  function renderPastEvents(events) {
    const rows = h('div', { id: 'events-past-list', class: 'event-list', hidden: !state.pastExpanded });
    const more = h('button', {
      type: 'button',
      class: 'button event-past-more',
      onClick: () => {
        state.pastRevealed += PAST_STEP;
        fill();
      },
    }, 'Show earlier');
    function fill() {
      const shownCount = state.pastExpanded ? Math.min(state.pastRevealed, events.length) : 0;
      rows.replaceChildren(...events.slice(events.length - shownCount).reverse().map(renderRow));
      const remaining = state.pastExpanded && shownCount < events.length;
      const hadFocus = document.activeElement === more;
      setHidden(more, !remaining);
      if (hadFocus && !remaining) toggle.focus();
    }
    const arrow = chevron('down');
    arrow.setAttribute('class', 'event-past-chevron');
    arrow.setAttribute('width', '20');
    arrow.setAttribute('height', '20');
    const toggle = h('button', {
      type: 'button',
      class: 'event-past-toggle',
      'aria-label': `Past events (${events.length})`,
      'aria-expanded': String(state.pastExpanded),
      'aria-controls': 'events-past-list',
      onClick: () => {
        state.pastExpanded = !state.pastExpanded;
        toggle.setAttribute('aria-expanded', String(state.pastExpanded));
        setHidden(rows, !state.pastExpanded);
        fill();
      },
    }, h('span', { class: 'event-past-label' },
      'Past events', h('span', { class: 'pill' }, String(events.length))), arrow);
    fill();
    return h('div', { class: 'event-past-group' }, toggle, rows, more);
  }

  function renderTodayDivider() {
    return h(
      'div',
      { class: 'event-today-divider', role: 'separator', 'aria-label': 'Today' },
      h('span', { class: 'event-today-label' }, 'Today'),
      h('span', { class: 'event-today-dot', 'aria-hidden': 'true' }),
      h('span', { class: 'event-today-line', 'aria-hidden': 'true' }),
    );
  }

  /**
   * The tabs above the list: All, then every category this year's events
   * actually use. A tab whose category disappears from the year (the last
   * event on it was retagged, or deleted) takes the selection back to All
   * rather than leaving the list filtered by something no longer offered.
   */
  function renderTabs() {
    const tabs = categoryTabs(state.events, state.categories);
    if (!tabs.some((tab) => tab.id === state.tab)) state.tab = 'all';

    el.tabs.replaceChildren(
      ...tabs.map((tab) =>
        h(
          'button',
          {
            type: 'button',
            class: 'filter-tab',
            'aria-selected': String(tab.id === state.tab),
            onClick: () => {
              state.tab = tab.id;
              showList();
            },
          },
          tab.name,
          h('span', { class: 'pill', dataset: { zero: String(tab.count === 0) } }, String(tab.count)),
        ),
      ),
    );
    setHidden(el.tabs, tabs.length <= 1);
  }

  function renderRow(event) {
    const status = eventStatus(event.checkin_closes_at);
    const links = event.event_categories ?? [];
    const evidence = event.event_evidence_requirements?.[0] ?? null;

    const chips = h(
      'span',
      { class: 'chip-row' },
      ...(links.length
        ? links.map((link) =>
            h(
              'span',
              { class: 'category-chip' },
              h(
                'span',
                {},
                `${link.categories?.name ?? 'Unknown category'}, ${creditLabel(link)}`,
              ),
            ),
          )
        : [h('span', { class: 'muted small' }, 'No categories')]),
    );

    // No injected clock, deliberately: release_at is an absolute instant the
    // server already computed from real wall time, and eventStatus() above
    // makes the same choice for checkin_closes_at rather than threading
    // ctx.now() through it.
    const publish = eventPublishStatus(event, state.autoPublishEnabled);

    // View event and QR are the only controls on a card. Edit, Publish,
    // Duplicate and Delete live on the event's own screen; QR stays here
    // because it is what an officer needs at the door. A click anywhere else
    // on the card opens the event too.
    const view = () => openDetail(event, { rememberOrigin: true });
    const actions = h(
      'div',
      { class: 'event-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'button button-small button-primary event-view',
          'aria-label': `View event: ${event.title}`,
          onClick: view,
        },
        'View event',
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'button button-small',
          'aria-label': `QR code for ${event.title}`,
          onClick: () => openQr(event),
        },
        'QR',
      ),
    );

    return h(
      'div',
      {
        class: 'event-row',
        dataset: { id: event.id, visible: String(publish.visible) },
        // View event is the keyboard and screen reader route.
        onClick: (click) => {
          if (click.target.closest('button, a, input, select')) return;
          view();
        },
      },
      h('span', { class: 'event-date' }, shortDate(event.occurred_on)),
      h(
        'span',
        { class: 'event-title-cell' },
        h('h3', { class: 'event-title' }, event.title),
        evidence ? h('span', { class: 'muted small' }, 'photo required') : null,
      ),
      chips,
      h('span', { class: 'event-counts muted small' }, countsLabel(event)),
      // One column, two different facts: whether the event is on /events
      // (the pill, which the card's left edge repeats in colour), and whether
      // the QR code is taking attendance (the dot line).
      h(
        'span',
        { class: 'event-status-stack' },
        h(
          'span',
          {
            class: 'event-publish-status',
            dataset: { visible: String(publish.visible), warn: String(publish.warn) },
          },
          h('span', { class: 'event-publish-pill' }, publish.label),
          publish.detail ? h('span', { class: 'event-publish-detail' }, publish.detail) : null,
        ),
        h(
          'span',
          {
            class: 'event-checkin-status',
            dataset: { status: status.toLowerCase() },
          },
          h('span', { class: 'event-status-dot', 'aria-hidden': 'true' }),
          `Attendance check-in ${status.toLowerCase()}`,
        ),
      ),
      actions,
    );
  }

  /** '12 of 20 signed up, 3 on waitlist, 8 attended, 2 to review' */
  function countsLabel(event) {
    const parts = [];
    const signups = event.signupCounts;
    if (event.signups_enabled || signups?.going || signups?.waitlist) {
      const going = signups?.going ?? 0;
      parts.push(event.signup_capacity
        ? `${going} of ${event.signup_capacity} signed up`
        : `${going} signed up`);
      if (signups?.waitlist) parts.push(`${signups.waitlist} on waitlist`);
    }
    parts.push(`${event.counts.approved} attended`);
    if (event.counts.pending) parts.push(`${event.counts.pending} to review`);
    return parts.join(', ');
  }

  function creditLabel(link) {
    if (link.credit_mode === 'from_submission') return 'member types the number';
    return String(Number(link.fixed_credit ?? 0));
  }

  // -------------------------------------------------------------------------
  // One event, in full
  // -------------------------------------------------------------------------

  function openDetail(
    event,
    { rememberOrigin = false, returnToReviewEventId = null } = {},
  ) {
    if (rememberOrigin) state.detailOriginEventId = event.id;
    state.detailReturnReviewEventId = returnToReviewEventId;
    state.view = 'detail';
    ctx.clearMessage();
    setHidden(el.formView, true);
    setHidden(el.toolbar, true);
    setHidden(el.tabs, true);
    setHidden(el.list, true);
    setHidden(el.empty, true);
    const opened = detail.open(event);
    if (rememberOrigin) el.detailBack.focus();
    return opened;
  }

  async function open(eventId, { returnToReview = false } = {}) {
    let event = state.events.find((row) => row.id === eventId);
    if (!event) {
      await load();
      event = state.events.find((row) => row.id === eventId);
    }
    if (!event) return false;
    await openDetail(event, { returnToReviewEventId: returnToReview ? event.id : null });
    return true;
  }

  /**
   * The check-in page, exactly as it reaches a member's phone.
   *
   * Same URL the QR code encodes, so what is previewed is what is printed:
   * anything else would be a second implementation of the thing this screen
   * exists to hand out. Opened in its own tab rather than in a frame, because
   * the check-in page is a separate document with its own session storage and
   * its own camera prompt, and an officer who checks in from the preview has
   * filed a real check-in, which is worth being obvious about.
   */
  function previewCheckin(event) {
    if (!event) return;
    const url = buildCheckinUrl(window.location.href, event.checkin_token);
    window.open?.(url, '_blank', 'noopener,noreferrer');
  }

  /**
   * The same event again, on today's date. Nothing is written: this opens the
   * New event form filled in, so the copy is created by the ordinary Save
   * path and gets its own check-in token from the database.
   */
  function duplicate(event) {
    state.draft = duplicateDraft(event, todayIsoDate());
    // The form comes along with the event. Questions get new ids on save,
    // because a question belongs to exactly one event.
    state.draftSignup = {
      members_only: Boolean(event.members_only),
      signups_enabled: Boolean(event.signups_enabled),
      signup_capacity: event.signup_capacity ?? null,
      signup_email_days_before: event.signup_email_days_before,
      signup_email_time: event.signup_email_time,
      signup_confirm_hours: event.signup_confirm_hours,
      signup_email_subject: event.signup_email_subject,
      signup_email_body: event.signup_email_body,
      event_signup_questions: (event.event_signup_questions ?? []).map(({ id, ...question }) => question),
      event_noshow_penalties: event.event_noshow_penalties ?? null,
    };
    const from = state.view;
    openForm(null);
    // Duplicate is pressed from the event being copied, so Cancel goes back to
    // it: the officer has not finished with it, they were making a second one.
    // Save is different, and stays on the list, because what they now want to
    // see is the copy they just made rather than the original.
    if (from === 'detail') state.formReturn = 'detail';
  }

  // -------------------------------------------------------------------------
  // The form: create and edit share every field below
  // -------------------------------------------------------------------------

  function todayIsoDate() {
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }

  function openForm(event = null) {
    if (state.categoryLoad !== 'ready' || state.termLoad !== 'ready') {
      const formError = state.categoryError ?? state.termError;
      if (formError) ctx.fail(formError, () => load());
      return;
    }
    // Read once and cleared, so Duplicate fills this form in and the next New
    // event opens blank. Ignored entirely when an event is being edited.
    const draft = event ? null : state.draft;
    const signupSource = event ?? (draft ? state.draftSignup : null);
    state.draft = null;
    state.draftSignup = null;

    // Edit pressed on the detail screen goes back to it, not to the list:
    // Cancel should return an officer to where they were, and after a save
    // they are still working through that event's attendees.
    state.formReturn = state.view === 'detail' && event ? 'detail' : 'list';
    state.view = 'form';
    state.editingEvent = event;
    state.saveEventId = event?.id ?? crypto.randomUUID();
    setHidden(el.error, true);
    el.error.textContent = '';

    el.formTitle.textContent = event ? 'Edit event' : 'New event';
    el.title.value = event?.title ?? draft?.title ?? '';
    el.date.value = event?.occurred_on ?? draft?.occurred_on ?? todayIsoDate();
    el.starts.value = toNewYorkDatetimeLocalValue(event?.starts_at ?? draft?.starts_at);
    el.ends.value = toNewYorkDatetimeLocalValue(event?.ends_at ?? draft?.ends_at);

    state.closesAutoLinked = !event;
    if (event?.checkin_closes_at) {
      el.noClose.checked = false;
      el.closes.value = toDatetimeLocalValue(event.checkin_closes_at);
      el.closes.disabled = false;
    } else if (event) {
      // An existing event with no close time: the officer chose that, so it
      // stays chosen rather than growing a default the moment the form opens.
      el.noClose.checked = true;
      el.closes.value = '';
      el.closes.disabled = true;
    } else {
      el.noClose.checked = false;
      el.closes.value = toDatetimeLocalValue(defaultCloseTime(el.date.value));
      el.closes.disabled = false;
    }

    setHidden(el.termField, state.terms.length === 0);
    el.term.replaceChildren(
      h('option', { value: '' }, 'No term'),
      ...state.terms.map((term) => h('option', { value: term.id }, term.label)),
    );
    el.term.value = event?.term_id ?? draft?.term_id ?? '';

    el.location.value = event?.location ?? draft?.location ?? '';
    el.attire.value = event?.attire ?? draft?.attire ?? '';
    // Not carried by Duplicate: a sign-up link is almost always specific to
    // one occurrence, and a stale form URL copied onto a new event is worse
    // than an officer having to paste it again.
    el.signup.value = event?.signup ?? '';
    el.description.value = event?.description ?? draft?.description ?? '';

    const links = event?.event_categories ?? draft?.categories ?? [];
    state.categoryRows = links.length
      ? links.map((link) => ({
          key: rowKey(),
          category_id: link.category_id,
          credit_mode: link.credit_mode,
          fixed_credit: link.fixed_credit ?? 1,
        }))
      : [{ key: rowKey(), category_id: '', credit_mode: 'fixed', fixed_credit: 1 }];
    const evidenceRow = event?.event_evidence_requirements?.[0] ?? null;
    state.evidence = evidenceRow
      ? { kind: evidenceRow.kind, prompt: evidenceRow.prompt }
      : draft?.evidence ?? null;

    el.membersOnly.checked = Boolean(signupSource?.members_only);
    el.signupsEnabled.checked = Boolean(signupSource?.signups_enabled);
    el.signupCapacity.value = signupSource?.signup_capacity ?? '';
    // Not carried by Duplicate: a close time belongs to one date.
    el.signupCloses.value = event?.signup_closes_at
      ? toNewYorkDatetimeLocalValue(event.signup_closes_at)
      : '';
    el.emailDays.value = String(signupSource?.signup_email_days_before ?? 2);
    el.emailTime.value = String(signupSource?.signup_email_time ?? '18:00').slice(0, 5);
    el.confirmHours.value = String(signupSource?.signup_confirm_hours ?? 24);
    el.emailSubject.value = signupSource?.signup_email_subject ?? DEFAULT_SUBJECT;
    el.emailBody.value = signupSource?.signup_email_body ?? DEFAULT_BODY;
    const rule = noshowRule(signupSource);
    el.penaltyEnabled.checked = Boolean(rule);
    el.penaltyPoints.value = String(rule ? Number(rule.points) : 1);
    el.penaltyGrace.value = String(rule?.grace_days ?? 2);
    state.penaltyCategoryId = rule?.category_id ?? '';
    renderPenaltyCategories();
    state.signupQuestions = [...(signupSource?.event_signup_questions ?? [])]
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      .map((question) => ({
        key: rowKey(),
        // Duplicate drops the ids (a question belongs to one event): new ones.
        id: question.id ?? crypto.randomUUID(),
        kind: question.kind,
        prompt: question.prompt,
        required: Boolean(question.is_required),
        choices: (question.options ?? []).join('\n'),
      }));

    renderCategoryRows();
    renderEvidenceFields();
    renderSignupFields();

    setHidden(el.list, true);
    setHidden(el.empty, true);
    setHidden(el.tabs, true);
    setHidden(el.toolbar, true);
    setHidden(el.detailView, true);
    setHidden(el.formView, false);
    el.title.focus();
  }

  /**
   * Visibility only: hides the form and brings the toolbar back, without
   * touching the list's own contents. Split out from closeForm() so a save
   * can hide the form the instant it starts reloading, rather than leaving
   * it up through the round trip: load() shows its own loading state and
   * then renders the list exactly once, at the end, and a form still on
   * screen underneath that loading state is the overlap this exists to
   * avoid.
   */
  function hideForm() {
    state.editingEvent = null;
    setHidden(el.formView, true);
    // Always the list, whatever the form was opened from: a save reloads, and
    // paint() has to have somewhere to draw. An edit that came from an event's
    // own screen is put back on it by returnAfterSave(), after the reload.
    state.view = 'list';
  }

  /** Cancel: back where the form was opened from, with nothing to reload. */
  function closeForm() {
    const wasOn = state.formReturn === 'detail' ? detail.currentId() : null;
    hideForm();
    const event = wasOn ? state.events.find((row) => row.id === wasOn) : null;
    if (event) openDetail(event);
    else showList();
  }

  /**
   * After a save that reloaded the list: an edit opened from an event's own
   * screen puts the officer back on it, now showing what they just saved.
   */
  function returnAfterSave() {
    if (state.formReturn !== 'detail') return;
    const event = state.events.find((row) => row.id === detail.currentId());
    if (event) openDetail(event);
  }

  // -- categories -------------------------------------------------------

  function renderCategoryRows() {
    el.categories.replaceChildren(...state.categoryRows.map(renderCategoryRow));
  }

  function renderCategoryRow(row) {
    const usedElsewhere = new Set(
      state.categoryRows.filter((other) => other.key !== row.key).map((other) => other.category_id),
    );
    const available = state.categories.filter(
      (category) =>
        (!category.archived_at || category.id === row.category_id) &&
        (category.id === row.category_id || !usedElsewhere.has(category.id)),
    );

    const categoryPicker = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Category',
        onChange: (event) => {
          const value = event.target.value;
          if (value === 'new') {
            event.target.value = row.category_id ?? '';
            newCategory(row);
            return;
          }
          row.category_id = value;
          renderCategoryRows();
        },
      },
      h('option', { value: '' }, 'Choose a category'),
      ...available.map((category) => h('option', { value: category.id, selected: category.id === row.category_id }, category.name)),
      ctx.isAdmin === false ? null : h('option', { value: 'new' }, 'New event category…'),
    );

    const creditInput = h('input', {
      class: 'input event-credit',
      type: 'number',
      min: '0',
      step: '0.5',
      value: String(Number(row.fixed_credit ?? 1)),
      disabled: row.credit_mode === 'from_submission',
      'aria-label': 'Credit',
      onInput: (event) => {
        // Kept as the raw string, not coerced here. An emptied box used to
        // become 0, which is a real credit value the database accepts
        // happily, so clearing the field awarded nobody anything and said
        // nothing about it. Validation at Save is what turns this into a
        // number, and refuses when it is not one.
        row.fixed_credit = event.target.value;
      },
    });

    // At most one row on the event may read the number off the submission
    // (the database's one_submitted_value_per_event index, see
    // events-model.js). validateCategoryRows() still refuses this at Save as
    // the backstop, but a checkbox another row already holds is disabled
    // here, so the constraint is visible on the row an officer would tick
    // rather than punitive after the fact.
    const anotherRowHasSubmission = state.categoryRows.some(
      (other) => other.key !== row.key && other.credit_mode === 'from_submission',
    );

    const submissionToggle = h('label', { class: 'event-checkbox event-checkbox-inline' },
      h('input', {
        type: 'checkbox',
        checked: row.credit_mode === 'from_submission',
        disabled: anotherRowHasSubmission,
        onChange: (event) => {
          row.credit_mode = event.target.checked ? 'from_submission' : 'fixed';
          renderCategoryRows();
        },
      }),
      'Member types the number',
    );

    const removeButton = h(
      'button',
      {
        type: 'button',
        class: 'button button-small button-danger',
        'aria-label': 'Remove category',
        onClick: () => {
          state.categoryRows = state.categoryRows.filter((other) => other.key !== row.key);
          if (!state.categoryRows.length) {
            state.categoryRows.push({ key: rowKey(), category_id: '', credit_mode: 'fixed', fixed_credit: 1 });
          }
          renderCategoryRows();
        },
      },
      'Remove',
    );

    return h(
      'div',
      { class: 'event-category-row' },
      categoryPicker,
      creditInput,
      submissionToggle,
      removeButton,
    );
  }

  async function newCategory(row) {
    const made = await askForCategory();
    if (!made) return;

    let category = null;
    try {
      const rows = await insert('categories', [
        {
          slug: uniqueSlug(made.name, state.categories.map((c) => c.slug)),
          name: made.name,
          sort_order: nextOrder(state.categories),
        },
      ]);
      category = rows?.[0];
      if (!category) throw new Error('nothing came back');
    } catch (err) {
      ctx.fail(err, null);
      return;
    }

    state.categories.push(category);
    ctx.onCategoriesChanged?.();
    if (row) row.category_id = category.id;
    renderCategoryRows();
    const said = `${category.name} added`;
    ctx.note(said);
    announce(said);
  }

  function askForCategory() {
    el.newCategoryName.value = '';
    setHidden(el.newCategoryError, true);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        el.newCategoryForm.removeEventListener('submit', onSubmit);
        el.newCategoryDialog.removeEventListener('close', onClose);
        resolve(value);
      };
      const onSubmit = (event) => {
        const name = el.newCategoryName.value.trim();
        if (!name) {
          event.preventDefault();
          setHidden(el.newCategoryError, false);
          el.newCategoryName.focus();
          return;
        }
        el.newCategoryDialog.close();
        finish({ name });
      };
      const onClose = () => finish(null);

      el.newCategoryForm.addEventListener('submit', onSubmit);
      el.newCategoryDialog.addEventListener('close', onClose, { once: true });
      el.newCategoryDialog.showModal();
      el.newCategoryName.focus();
    });
  }

  function addCategoryRow() {
    state.categoryRows.push({ key: rowKey(), category_id: '', credit_mode: 'fixed', fixed_credit: 1 });
    renderCategoryRows();
  }

  // -- photo requirement --------------------------------------------------

  function renderEvidenceFields() {
    el.evidenceRequired.checked = Boolean(state.evidence);
    setHidden(el.evidenceFields, !state.evidence);
    el.evidenceKind.value = state.evidence?.kind ?? EVIDENCE_KINDS[0].value;
    el.evidencePrompt.value = state.evidence?.prompt ?? '';
    el.evidencePrompt.placeholder = defaultPromptFor(el.evidenceKind.value);
  }

  function onEvidenceRequiredChange() {
    state.evidence = el.evidenceRequired.checked
      ? { kind: el.evidenceKind.value || EVIDENCE_KINDS[0].value, prompt: el.evidencePrompt.value.trim() || null }
      : null;
    renderEvidenceFields();
  }

  function onEvidenceKindChange() {
    if (!state.evidence) return;
    state.evidence.kind = el.evidenceKind.value;
    el.evidencePrompt.placeholder = defaultPromptFor(state.evidence.kind);
  }

  function onEvidencePromptChange() {
    if (!state.evidence) return;
    state.evidence.prompt = el.evidencePrompt.value.trim() || null;
  }

  // -- sign-ups -------------------------------------------------------------

  const QUESTION_KINDS = [
    { value: 'short_text', label: 'Short answer' },
    { value: 'long_text', label: 'Paragraph' },
    { value: 'single_choice', label: 'Multiple choice' },
    { value: 'multi_choice', label: 'Checkboxes' },
  ];
  const isChoiceKind = (kind) => kind === 'single_choice' || kind === 'multi_choice';

  /** The form section follows its checkbox: the link field when off, the builder when on. */
  function renderSignupFields() {
    const on = el.signupsEnabled.checked;
    setHidden(el.signupFields, !on);
    setHidden(el.signupLinkField, on);
    renderSignupQuestions();
    renderPenalty();
    renderEmailPreview();
  }

  // -- the no-show penalty --------------------------------------------------

  /** PostgREST embeds a one-to-one table as an object, or null. */
  function noshowRule(source) {
    const rule = source?.event_noshow_penalties;
    return Array.isArray(rule) ? rule[0] ?? null : rule ?? null;
  }

  /**
   * Live categories, plus the one already on the rule if it has been retired
   * since, so an old event saves again unchanged. Clinical first when nothing
   * is picked yet, since that is the rule the club runs.
   */
  function renderPenaltyCategories() {
    const offered = state.categories.filter(
      (category) => !category.archived_at || category.id === state.penaltyCategoryId,
    );
    if (!state.penaltyCategoryId) {
      state.penaltyCategoryId =
        offered.find((category) => /clinical/i.test(category.name) && !/non/i.test(category.name))?.id ??
        offered[0]?.id ?? '';
    }
    el.penaltyCategory.replaceChildren(
      ...offered.map((category) => h('option', { value: category.id }, category.name)),
    );
    el.penaltyCategory.value = state.penaltyCategoryId;
  }

  /** The rule as members will read it, or null when it is off or incomplete. */
  function penaltyFromFields() {
    if (!el.penaltyEnabled.checked) return null;
    const category = state.categories.find((row) => row.id === el.penaltyCategory.value);
    const points = Number(el.penaltyPoints.value);
    if (!category || !Number.isFinite(points) || points <= 0) return null;
    return { points, category: category.name };
  }

  function renderPenalty() {
    const on = el.penaltyEnabled.checked;
    setHidden(el.penaltyFields, !on);
    const rule = penaltyFromFields();
    const grace = Number(el.penaltyGrace.value);
    const text = rule ? penaltyText(rule) : '';
    el.penaltySummary.textContent = text
      ? `${text}, applies ${grace === 0 ? 'when the event ends' : `${plural(grace, 'day')} after the event`}`
      : '';
    setHidden(el.penaltySummary, !text);
  }

  // -- the confirmation email ---------------------------------------------

  /** The field a placeholder chip inserts into: whichever was used last. */
  let emailTarget = null;

  function insertPlaceholder(token) {
    const field = emailTarget ?? el.emailBody;
    const start = field.selectionStart ?? field.value.length;
    const end = field.selectionEnd ?? field.value.length;
    field.value = `${field.value.slice(0, start)}${token}${field.value.slice(end)}`;
    field.focus();
    field.setSelectionRange(start + token.length, start + token.length);
    renderEmailPreview();
  }

  /**
   * When the email goes out for this event, and the email itself, filled in
   * with the first real sign-up's name when there is one, as the database
   * will fill it in.
   */
  function renderEmailPreview() {
    if (!el.signupsEnabled.checked) return;
    const occurredOn = el.date.value;
    const sendAt = emailAt(occurredOn, Number(el.emailDays.value || 0), el.emailTime.value || '18:00');
    const hours = Number(el.confirmHours.value || 24);
    const starts = fromNewYorkDatetimeLocalValue(el.starts.value, state.editingEvent?.starts_at ?? null);
    const ends = fromNewYorkDatetimeLocalValue(el.ends.value, state.editingEvent?.ends_at ?? null);
    let confirmBy = sendAt ? new Date(sendAt.getTime() + hours * 3600000) : new Date();
    if (starts && confirmBy > new Date(starts)) confirmBy = new Date(starts);

    if (!sendAt) {
      el.emailWhen.textContent = '';
    } else if (sendAt <= new Date()) {
      el.emailWhen.textContent = 'Sends right after each sign-up, this time has passed';
    } else {
      el.emailWhen.textContent = `Sends ${confirmByLabel(sendAt)}, confirm by ${confirmByLabel(confirmBy)}`;
    }

    const values = {
      name: 'Grace Okonkwo',
      event: {
        title: el.title.value.trim() || 'Event title',
        occurred_on: occurredOn,
        starts_at: starts,
        ends_at: ends,
        location: el.location.value.trim() || null,
      },
      confirmBy,
      penalty: penaltyFromFields(),
    };
    el.emailPreviewSubject.textContent = renderEmail(el.emailSubject.value || DEFAULT_SUBJECT, values);
    el.emailPreviewBody.textContent = renderEmail(el.emailBody.value || DEFAULT_BODY, values);
    const notice = penaltyText(values.penalty);
    el.emailPreviewNotice.textContent = notice;
    setHidden(el.emailPreviewNotice, !notice);
  }

  function renderSignupQuestions() {
    el.signupQuestions.replaceChildren(
      ...state.signupQuestions.map((question, index) => renderSignupQuestion(question, index)),
    );
  }

  function renderSignupQuestion(question, index) {
    const last = state.signupQuestions.length - 1;
    const promptId = `signup-q-${question.key}`;
    const choicesId = `signup-q-choices-${question.key}`;
    const move = (delta) => {
      const list = state.signupQuestions;
      const [moved] = list.splice(index, 1);
      list.splice(index + delta, 0, moved);
      renderSignupQuestions();
      const buttons = el.signupQuestions.querySelectorAll(`[data-key="${question.key}"] .button-icon`);
      (delta < 0 ? buttons[0] : buttons[1])?.focus();
    };

    const kind = h(
      'select',
      {
        class: 'select',
        'aria-label': `Question ${index + 1} type`,
        onChange: (change) => {
          question.kind = change.target.value;
          renderSignupQuestions();
        },
      },
      ...QUESTION_KINDS.map((option) =>
        h('option', { value: option.value, selected: option.value === question.kind }, option.label)),
    );

    return h(
      'li',
      { class: 'signup-question', dataset: { key: question.key } },
      h(
        'div',
        { class: 'signup-question-head' },
        h('span', { class: 'signup-question-number', 'aria-hidden': 'true' }, String(index + 1)),
        h('input', {
          id: promptId,
          class: 'input',
          type: 'text',
          maxlength: '300',
          autocomplete: 'off',
          placeholder: 'Question',
          'aria-label': `Question ${index + 1}`,
          value: question.prompt,
          onInput: (input) => {
            question.prompt = input.target.value;
          },
        }),
        kind,
      ),
      isChoiceKind(question.kind)
        ? h(
            'div',
            { class: 'signup-question-choices' },
            h('label', { class: 'label', for: choicesId }, 'Choices, one per line'),
            h('textarea', {
              id: choicesId,
              class: 'input',
              rows: String(Math.max(3, question.choices.split('\n').length)),
              value: question.choices,
              onInput: (input) => {
                question.choices = input.target.value;
              },
            }),
          )
        : null,
      h(
        'div',
        { class: 'signup-question-foot' },
        h(
          'label',
          { class: 'event-checkbox' },
          h('input', {
            type: 'checkbox',
            checked: question.required,
            onChange: (change) => {
              question.required = change.target.checked;
            },
          }),
          'Required',
        ),
        moveButton({
          direction: 'up',
          title: `Move question ${index + 1} up`,
          disabled: index === 0,
          onClick: () => move(-1),
        }),
        moveButton({
          direction: 'down',
          title: `Move question ${index + 1} down`,
          disabled: index === last,
          onClick: () => move(1),
        }),
        h('button', {
          type: 'button',
          class: 'button button-small button-danger',
          'aria-label': `Remove question ${index + 1}`,
          onClick: () => {
            state.signupQuestions.splice(index, 1);
            renderSignupQuestions();
            el.signupQuestionAdd.focus();
          },
        }, 'Remove'),
      ),
    );
  }

  function addSignupQuestion() {
    // The id is made here, not by the server, so a retried save cannot give
    // the same question a second id and strand the answers under the first.
    const question = { key: rowKey(), id: crypto.randomUUID(), kind: 'short_text', prompt: '', required: false, choices: '' };
    state.signupQuestions.push(question);
    renderSignupQuestions();
    document.getElementById(`signup-q-${question.key}`)?.focus();
  }

  /** What save_event() takes as p_signup_form, or an error to show. */
  function signupFormFromFields() {
    const capacityText = el.signupCapacity.value.trim();
    const capacity = capacityText === '' ? null : Number(capacityText);
    if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1 || capacity > 5000)) {
      return { error: 'Spots must be a whole number from 1 to 5000', focus: el.signupCapacity };
    }
    const questions = [];
    for (const [index, question] of state.signupQuestions.entries()) {
      const prompt = question.prompt.trim();
      if (!prompt) {
        return { error: `Question ${index + 1} needs a prompt`, focus: document.getElementById(`signup-q-${question.key}`) };
      }
      const options = isChoiceKind(question.kind)
        ? [...new Set(question.choices.split('\n').map((line) => line.trim()).filter(Boolean))]
        : [];
      if (isChoiceKind(question.kind) && !options.length) {
        return { error: `Question ${index + 1} needs choices`, focus: document.getElementById(`signup-q-choices-${question.key}`) };
      }
      questions.push({ id: question.id, kind: question.kind, prompt, required: question.required, options });
    }
    const days = Number(el.emailDays.value);
    if (!Number.isInteger(days) || days < 0 || days > 30) {
      return { error: 'Send the email 0 to 30 days before', focus: el.emailDays };
    }
    const hours = Number(el.confirmHours.value);
    if (!Number.isInteger(hours) || hours < 1 || hours > 168) {
      return { error: 'Confirm within 1 to 168 hours', focus: el.confirmHours };
    }
    if (!el.emailTime.value) {
      return { error: 'Pick a time for the email', focus: el.emailTime };
    }
    let noshowPenalty = null;
    if (el.signupsEnabled.checked && el.penaltyEnabled.checked) {
      const points = Number(el.penaltyPoints.value);
      if (!el.penaltyPoints.value.trim() || !Number.isFinite(points) || points <= 0 || points > 100) {
        return { error: 'Penalty points must be more than 0 and at most 100', focus: el.penaltyPoints };
      }
      const grace = Number(el.penaltyGrace.value);
      if (!Number.isInteger(grace) || grace < 0 || grace > 30) {
        return { error: 'Penalty applies 0 to 30 days after the event', focus: el.penaltyGrace };
      }
      if (!el.penaltyCategory.value) {
        return { error: 'Pick a category for the penalty', focus: el.penaltyCategory };
      }
      noshowPenalty = { points, category_id: el.penaltyCategory.value, grace_days: grace };
    }
    if (el.signupsEnabled.checked) {
      // The server refuses this too; saying it here points at the field.
      const sendAt = emailAt(el.date.value, days, el.emailTime.value);
      const starts = fromNewYorkDatetimeLocalValue(el.starts.value, state.editingEvent?.starts_at ?? null);
      const eventStart = starts ? new Date(starts) : emailAt(el.date.value, -1, '00:00');
      if (sendAt && eventStart && sendAt >= eventStart) {
        return { error: 'Send the email before the event starts', focus: el.emailDays };
      }
    }
    return {
      form: {
        email_days_before: days,
        email_time: el.emailTime.value,
        confirm_hours: hours,
        email_subject: el.emailSubject.value.trim(),
        email_body: el.emailBody.value.trim(),
        enabled: el.signupsEnabled.checked,
        members_only: el.membersOnly.checked,
        capacity,
        closes_at: fromNewYorkDatetimeLocalValue(el.signupCloses.value, state.editingEvent?.signup_closes_at ?? null),
        questions,
        noshow_penalty: noshowPenalty,
      },
    };
  }

  // -------------------------------------------------------------------------
  // Close time and date wiring
  // -------------------------------------------------------------------------

  function onDateChange() {
    if (state.closesAutoLinked && !el.noClose.checked) {
      el.closes.value = toDatetimeLocalValue(defaultCloseTime(el.date.value));
    }
  }

  function onClosesInput() {
    state.closesAutoLinked = false;
  }

  function onNoCloseChange() {
    el.closes.disabled = el.noClose.checked;
    if (el.noClose.checked) {
      el.closes.value = '';
    } else if (state.closesAutoLinked) {
      el.closes.value = toDatetimeLocalValue(defaultCloseTime(el.date.value));
    }
  }

  // -------------------------------------------------------------------------
  // Writing
  // -------------------------------------------------------------------------

  function setBusy(on) {
    state.busy = on;
    el.save.disabled = on;
    el.cancel.disabled = on;
  }

  function fieldsFromForm() {
    return {
      title: el.title.value.trim(),
      occurred_on: el.date.value,
      starts_at: fromNewYorkDatetimeLocalValue(
        el.starts.value,
        state.editingEvent?.starts_at ?? null,
      ),
      ends_at: fromNewYorkDatetimeLocalValue(
        el.ends.value,
        state.editingEvent?.ends_at ?? null,
      ),
      term_id: el.term.value || null,
      checkin_closes_at: el.noClose.checked ? null : fromDatetimeLocalValue(el.closes.value),
      // save_event_config() blanks these to null itself when the box is
      // empty (nullif(btrim(...), '')), so the trim here only keeps what the
      // form shows in step with what the RPC will actually store.
      location: el.location.value.trim(),
      attire: el.attire.value.trim(),
      signup: el.signup.value.trim(),
      description: el.description.value.trim(),
    };
  }

  function showFormError(message) {
    el.error.textContent = message;
    setHidden(el.error, false);
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (state.busy) return;

    const fields = fieldsFromForm();
    if (!fields.title) {
      showFormError('Type a title');
      el.title.focus();
      return;
    }
    if (!fields.occurred_on) {
      showFormError('Pick a date');
      el.date.focus();
      return;
    }
    if (Boolean(el.starts.value) !== Boolean(el.ends.value)) {
      showFormError('Enter both event times, or leave both blank');
      (el.starts.value ? el.ends : el.starts).focus();
      return;
    }
    if ((el.starts.value && !fields.starts_at) || (el.ends.value && !fields.ends_at)) {
      showFormError('Enter valid Eastern times');
      return;
    }
    if (fields.starts_at && new Date(fields.ends_at) <= new Date(fields.starts_at)) {
      showFormError('End must be after start');
      el.ends.focus();
      return;
    }

    // A picker left on "Choose a category" is simply not counted, the same
    // as if that row had been removed: an event is allowed to carry no
    // categories yet (v_config_warnings flags that, and this screen does not
    // block it).
    const desiredCategories = state.categoryRows
      .filter((row) => row.category_id)
      .map((row) => ({
        category_id: row.category_id,
        credit_mode: row.credit_mode,
        fixed_credit: row.credit_mode === 'from_submission' ? 1 : parseCredit(row.fixed_credit),
      }));
    const categoryError = validateCategoryRows(desiredCategories);
    if (categoryError) {
      showFormError(categoryError);
      return;
    }

    const signup = signupFormFromFields();
    if (signup.error) {
      showFormError(signup.error);
      signup.focus?.focus();
      return;
    }

    setHidden(el.error, true);
    ctx.clearMessage();
    setBusy(true);

    await saveEvent(fields, desiredCategories, signup.form);

    setBusy(false);
  }

  async function saveEvent(fields, desiredCategories, signupForm) {
    const wasEdit = Boolean(state.editingEvent);
    const savedYearId = ctx.year.id;
    try {
      await callRpc('save_event', {
        p_event_id: state.saveEventId,
        p_academic_year_id: ctx.year.id,
        p_event: fields,
        p_categories: desiredCategories,
        p_evidence: state.evidence
          ? { kind: state.evidence.kind, prompt: state.evidence.prompt }
          : null,
        p_expected_config_version: wasEdit ? state.editingEvent.config_version : null,
        p_create: !wasEdit,
        p_signup_form: signupForm,
      });
    } catch (err) {
      if (err?.code === 'PDS15') {
        // The form is a stale snapshot. Close it and reload the authoritative
        // event before showing the conflict, so Reload cannot resubmit stale
        // categories or evidence.
        hideForm();
        await load();
      }
      ctx.fail(err, null);
      return;
    }

    const said = wasEdit ? `${fields.title} saved` : `${fields.title} created`;
    ctx.note(said);
    announce(said);
    hideForm();
    await load();
    ctx.onEventsChanged?.();
    if (wasEdit) returnAfterSave();
    // If the officer switched the year selector while save_event_config or
    // the load() above was still in flight, a newer load() from
    // yearChanged() can win the race and leave state.events holding a
    // different year's rows by now. Skip the offer rather than search a
    // year that isn't this save's own: today's UUID-keyed .find() would
    // just fail to match and no-op anyway, but this makes that intentional.
    if (ctx.year.id === savedYearId) {
      await maybeOfferImmediatePublish(state.events.find((row) => row.id === state.saveEventId), { created: !wasEdit });
    }
  }

  // -------------------------------------------------------------------------
  // The QR dialog
  // -------------------------------------------------------------------------

  function openQr(event) {
    const url = buildCheckinUrl(window.location.href, event.checkin_token);
    const qr = encodeQR(url);

    el.qrTitle.textContent = event.title;
    el.qrMeta.textContent = shortDate(event.occurred_on);
    el.qrImage.replaceChildren(qrToSvgElement(qr, { pixelSize: 240 }));
    el.qrUrl.textContent = url;
    el.qrCopyStatus.textContent = '';

    el.qrDownload.onclick = () => downloadQr(qr, event);
    el.qrCopy.onclick = () => copyLink(url);
    el.qrPreview.onclick = () => previewCheckin(event);

    el.qrDialog.showModal();
  }

  function downloadQr(qr, event) {
    const canvas = document.createElement('canvas');
    qrDrawToCanvas(qr, canvas, { pixelSize: 512 });
    const link = document.createElement('a');
    link.href = canvas.toDataURL('image/png');
    link.download = qrFileName(event.title, event.occurred_on);
    document.body.append(link);
    link.click();
    link.remove();
  }

  async function copyLink(url) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        copyLinkFallback(url);
      }
      el.qrCopyStatus.textContent = 'Copied';
    } catch {
      try {
        copyLinkFallback(url);
        el.qrCopyStatus.textContent = 'Copied';
      } catch {
        el.qrCopyStatus.textContent = 'Could not copy, select the link';
      }
    }
  }

  function copyLinkFallback(url) {
    const input = document.createElement('textarea');
    input.value = url;
    input.setAttribute('readonly', '');
    input.style.position = 'fixed';
    input.style.opacity = '0';
    document.body.append(input);
    input.select();
    const ok = document.execCommand('copy');
    input.remove();
    if (!ok) throw new Error('execCommand copy refused');
  }

  // -------------------------------------------------------------------------
  // The publish-after-save dialog
  // -------------------------------------------------------------------------

  /**
   * A dialog that answers true when it is submitted and false when it is
   * dismissed. Modeled on requirements.js's decide(): close() fires its event
   * as a queued task, so the cancel path can still run after submit decided.
   */
  function decideDialog(dialog, form) {
    return new Promise((resolve) => {
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        form.removeEventListener('submit', onSubmit);
        dialog.removeEventListener('close', onClose);
        resolve(value);
      };
      const onSubmit = () => {
        dialog.close();
        finish(true);
      };
      const onClose = () => finish(false);

      form.addEventListener('submit', onSubmit);
      dialog.addEventListener('close', onClose, { once: true });
      dialog.showModal();
    });
  }

  /**
   * Right after Save, the one moment the officer is looking at this event:
   *
   *   a new event dated within two weeks, which the Monday drop would
   *   otherwise hold back until the next Monday, and
   *   any event whose drop lands after its own date, which would otherwise
   *   never publish at all (docs/05-events-page.md).
   *
   * release_at and is_visible are read off the reloaded row, never
   * recomputed here: the Monday arithmetic lives in Postgres on purpose.
   */
  async function maybeOfferImmediatePublish(event, { created = false } = {}) {
    if (!event || event.is_visible) return;
    const today = todayInNewYork(ctx.now?.() ?? new Date());
    const daysOut = daysBetween(today, event.occurred_on);
    const soon = created && daysOut >= 0 && daysOut <= 14;
    // With the auto-publish toggle off there is no drop to promise, and an
    // event that never drops is only worth asking about when it is new.
    const missesDrop = state.autoPublishEnabled && releasesAfterEvent(event);
    if (!soon && !missesDrop) return;

    const when = daysOut === 0 ? 'today' : daysOut === 1 ? 'tomorrow' : `${daysOut} days out`;
    el.publishAfterMeta.textContent = `${shortDate(event.occurred_on)} ${event.title}, ${when}`;
    el.publishAfterDrop.textContent = !state.autoPublishEnabled
      ? 'Automatic publishing is off'
      : missesDrop
        ? 'Monday drop lands after the event'
        : `Monday drop ${releaseAtLabel(event.release_at)}`;
    const confirmed = await decideDialog(el.publishAfterDialog, el.publishAfterForm);
    if (!confirmed) return;
    try {
      await callRpc('set_event_published', { p_event_id: event.id, p_published: true });
      const said = `${event.title} published`;
      ctx.note(said);
      announce(said);
      await load({ quiet: true });
      ctx.onEventsChanged?.();
    } catch (err) {
      ctx.fail(err, null);
    }
  }

  /** Whole days from one 'YYYY-MM-DD' to another. */
  function daysBetween(from, to) {
    const parse = (value) => {
      const [y, m, d] = String(value).slice(0, 10).split('-').map(Number);
      return Date.UTC(y, m - 1, d);
    };
    return Math.round((parse(to) - parse(from)) / 86400000);
  }

  // -------------------------------------------------------------------------
  // Wiring
  // -------------------------------------------------------------------------

  function wire() {
    syncFormAvailability();
    el.newButton.addEventListener('click', () => openForm(null));
    el.autoPublishToggle?.addEventListener('change', () => changeAutoPublish(el.autoPublishToggle.checked));
    el.cancel.addEventListener('click', closeForm);

    el.search.addEventListener('input', () => {
      state.query = el.search.value;
      showList();
    });
    el.status.replaceChildren(
      ...EVENT_STATUS_FILTERS.map((option) => h('option', { value: option.value }, option.label)),
    );
    el.status.value = state.status;
    el.status.addEventListener('change', () => {
      state.status = el.status.value;
      showList();
    });
    el.sort.replaceChildren(
      ...EVENT_SORTS.map((option) => h('option', { value: option.value }, option.label)),
    );
    el.sort.value = state.sort;
    el.sort.addEventListener('change', () => {
      state.sort = el.sort.value;
      showList();
    });

    el.form.addEventListener('submit', onSubmit);
    el.categoryAdd.addEventListener('click', addCategoryRow);
    el.date.addEventListener('change', onDateChange);
    el.closes.addEventListener('input', onClosesInput);
    el.noClose.addEventListener('change', onNoCloseChange);
    el.evidenceRequired.addEventListener('change', onEvidenceRequiredChange);
    el.evidenceKind.addEventListener('change', onEvidenceKindChange);
    el.evidencePrompt.addEventListener('input', onEvidencePromptChange);
    el.signupsEnabled.addEventListener('change', renderSignupFields);
    el.signupQuestionAdd.addEventListener('click', addSignupQuestion);
    const onPenaltyInput = () => {
      state.penaltyCategoryId = el.penaltyCategory.value;
      renderPenalty();
      renderEmailPreview();
    };
    for (const field of [el.penaltyEnabled, el.penaltyCategory]) field.addEventListener('change', onPenaltyInput);
    for (const field of [el.penaltyPoints, el.penaltyGrace]) field.addEventListener('input', onPenaltyInput);
    el.emailPlaceholders.replaceChildren(
      ...PLACEHOLDERS.map((placeholder) => {
        const chip = h('button', {
          type: 'button',
          class: 'chip-button',
          'aria-label': `Insert ${placeholder.label}`,
          onClick: () => insertPlaceholder(placeholder.token),
        }, placeholder.label);
        // Keeps the caret where it was in the field being written.
        chip.addEventListener('mousedown', (down) => down.preventDefault());
        return chip;
      }),
    );
    for (const field of [el.emailSubject, el.emailBody]) {
      field.addEventListener('focus', () => {
        emailTarget = field;
      });
    }
    el.emailReset.addEventListener('click', () => {
      el.emailSubject.value = DEFAULT_SUBJECT;
      el.emailBody.value = DEFAULT_BODY;
      renderEmailPreview();
    });
    for (const field of [el.emailDays, el.emailTime, el.confirmHours, el.emailSubject, el.emailBody,
                         el.title, el.date, el.starts, el.ends, el.location]) {
      field.addEventListener('input', renderEmailPreview);
    }

    el.newCategoryDialog.querySelector('[data-close]')?.addEventListener('click', () => el.newCategoryDialog.close());
    el.qrDialog.querySelector('[data-close]')?.addEventListener('click', () => el.qrDialog.close());
    el.publishAfterDialog.querySelector('[data-close]')?.addEventListener('click', () => el.publishAfterDialog.close());
  }

  /**
   * The year in the top bar just changed.
   *
   * Called BEFORE the reload, and synchronously, which is the whole point. The
   * post-load check below is still there as a backstop, but it lands only when
   * the requests come back: on a slow connection that leaves the old event, or
   * a filled-in form, on screen and pressable under a selector that already
   * names the new year, and a Save in that gap writes the event into the new
   * year with the old year's fields. If the load fails outright, the backstop
   * never runs at all.
   *
   * So the screen is taken down the moment the officer picks a year, and the
   * reload paints the list for the year they picked.
   */
  function yearChanged() {
    const wasEditing = state.view === 'form';
    resetPast();
    detail.dismiss();
    hideForm();
    state.view = 'list';
    // Nothing on screen belongs to the new year yet, so the list is emptied
    // rather than left showing the old year's rows while the read is in
    // flight. showList() is what fills it, once load() lands.
    state.events = [];
    setHidden(el.list, true);
    setHidden(el.empty, true);
    setHidden(el.detailView, true);
    setHidden(el.toolbar, false);
    if (wasEditing) ctx.note('Not saved, the year changed', 'warn');
  }

  return {
    mount() {
      setHidden($('events-auto-publish'), ctx.isAdmin === false);
      wire();
      detail.mount();
      return load();
    },
    reload: () => load(),
    open,
    yearChanged,
    hasLoaded: () => state.loaded,
  };
}
