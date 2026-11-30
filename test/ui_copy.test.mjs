// UI copy reads as software labels, not as an assistant's pronouncements.
// See "UI copy style" in CLAUDE.md and scripts/check_ui_copy.mjs.

import test from 'node:test';
import assert from 'node:assert/strict';

import { findAllCaps, findTerminalPeriods, readsAsPronouncement, stylesAllCaps } from '../scripts/check_ui_copy.mjs';

test('no page or script carries pronouncement-style copy', async () => {
  assert.deepEqual(await findTerminalPeriods(), []);
});

test('no stylesheet, page or script renders text in all caps', async () => {
  assert.deepEqual(await findAllCaps(), []);
});

test('the all-caps check catches caps styling and leaves acronyms alone', () => {
  for (const line of [
    '  text-transform: uppercase;',
    '<span style="text-transform:UPPERCASE">',
    "el.style.textTransform = 'uppercase';",
    '  font-variant-caps: all-small-caps;',
    '  font-variant: small-caps;',
  ]) {
    assert.equal(stylesAllCaps(line), true, line);
  }
  for (const line of ['  text-transform: none;', '>Export CSV<', "'PDSA UCF'", '  font-variant-numeric: tabular-nums;']) {
    assert.equal(stylesAllCaps(line), false, line);
  }
});

test('the checker catches the shapes it exists for', () => {
  for (const copy of [
    'Everything.',
    'Nobody has checked in yet.',
    'Points, honorary status and this year\'s attendance, by name.',
    'Upcoming published events. No sign-in',
    'Nobody on the roster',
    'Nothing waiting',
    'Saved by x. Reload the page',
  ]) {
    assert.equal(readsAsPronouncement(copy), true, copy);
  }
  for (const copy of ['No check-ins', 'All permissions', 'Try again', 'eq.', './rest.js', 'Loading…', '2.5']) {
    assert.equal(readsAsPronouncement(copy), false, copy);
  }
});
