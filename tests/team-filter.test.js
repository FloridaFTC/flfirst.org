'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../static/site.js'), 'utf8');

test('team league filter shows counts, unassigned teams, empty matches, and all teams', () => {
  const cards = ['league:EX', 'league:OTHER', 'league:EX', 'unassigned']
    .map(teamLeague => ({ dataset: { teamLeague }, hidden: false }));
  const filter = { value: '', addEventListener(type, callback) { this[type] = callback; } };
  const controls = { hidden: true, querySelector: () => filter };
  const list = { querySelectorAll: () => cards };
  const status = { textContent: '' };
  const empty = { hidden: true };
  const elements = {
    '[data-team-list]': list,
    '[data-team-controls]': controls,
    '[data-team-filter-status]': status,
    '[data-team-filter-empty]': empty,
  };
  const document = {
    documentElement: { classList: { add() {} } },
    querySelector: selector => elements[selector] || null,
  };
  vm.runInNewContext(script, { document, Date, Intl });

  assert.equal(controls.hidden, false);
  assert.equal(status.textContent, 'Showing 4 of 4 teams.');
  for (const [value, expected, count] of [
    ['league:EX', [false, true, false, true], 2],
    ['unassigned', [true, true, true, false], 1],
    ['league:missing', [true, true, true, true], 0],
    ['', [false, false, false, false], 4],
  ]) {
    filter.value = value;
    filter.change();
    assert.deepEqual(cards.map(card => card.hidden), expected);
    assert.equal(status.textContent, `Showing ${count} of 4 teams.`);
    assert.equal(empty.hidden, count > 0);
  }
});
