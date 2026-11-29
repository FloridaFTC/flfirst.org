'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const script = fs.readFileSync(path.join(__dirname, '../static/site.js'), 'utf8');

class Element {
  constructor(dataset = {}) {
    this.dataset = dataset;
    this.children = [];
    this.listeners = {};
    this.hidden = false;
    this.textContent = '';
  }

  addEventListener(type, callback) {
    this.listeners[type] = callback;
  }

  append(...children) {
    this.children.push(...children);
  }

  replaceChildren(...children) {
    this.children = children;
  }
}

function setup(now, events) {
  const cards = events.map(([name, league, start, end]) => {
    const card = new Element({ eventLeague: league, eventDateStart: start, eventDateEnd: end });
    card.name = name;
    return card;
  });
  const eventList = new Element();
  eventList.querySelectorAll = () => cards;
  const filter = new Element();
  filter.value = 'all';
  const date = new Element();
  date.value = 'date';
  date.checked = true;
  const league = new Element();
  league.value = 'league';
  league.checked = false;
  const controls = new Element();
  controls.hidden = true;
  controls.querySelector = () => filter;
  controls.querySelectorAll = () => [date, league];
  const status = new Element();
  const empty = new Element();
  const elements = {
    '[data-event-list]': eventList,
    '[data-event-controls]': controls,
    '[data-event-filter-status]': status,
    '[data-event-filter-empty]': empty,
  };
  const document = {
    documentElement: { classList: { add() {} } },
    querySelector: selector => elements[selector] || null,
    createElement: tagName => Object.assign(new Element(), { tagName }),
    addEventListener(type, callback) { this.listeners[type] = callback; },
    listeners: {},
    hidden: false,
  };
  let currentTime = now;
  class Clock extends Date {
    constructor(...args) {
      super(...(args.length ? args : [currentTime]));
    }
  }
  vm.runInNewContext(script, { document, Date: Clock, Intl });
  return {
    eventList, filter, date, league, controls, status, empty, document,
    setTime(value) { currentTime = value; },
    groups() {
      return eventList.children.map(section => ({
        title: section.children[0].textContent,
        events: section.children[1].children.map(card => card.name),
      }));
    },
  };
}

test('date and league views retain all events, filter both views, and use Florida end dates', () => {
  const page = setup('2026-11-29T04:30:00Z', [
    ['Earlier', 'Beta', '2026-11-27', '2026-11-27'],
    ['Ongoing', 'Alpha', '2026-11-27', '2026-11-29'],
    ['Today', 'Beta', '2026-11-28', '2026-11-28'],
    ['Statewide', 'Statewide', '2026-11-29', '2026-11-29'],
    ['Later', 'Alpha', '2026-12-01', '2026-12-01'],
  ]);
  assert.equal(page.controls.hidden, false);
  assert.equal(page.eventList.children[0].children[0].tagName, 'h2');
  assert.deepEqual(page.groups(), [
    { title: 'Upcoming events', events: ['Ongoing', 'Today', 'Statewide', 'Later'] },
    { title: 'Past events', events: ['Earlier'] },
  ]);
  assert.equal(page.status.textContent, 'Showing 5 of 5 events.');

  page.date.checked = false;
  page.league.checked = true;
  page.league.listeners.change();
  assert.deepEqual(page.groups(), [
    { title: 'Statewide events', events: ['Statewide'] },
    { title: 'Alpha League', events: ['Ongoing', 'Later'] },
    { title: 'Beta League', events: ['Earlier', 'Today'] },
  ]);

  page.filter.value = 'Beta';
  page.filter.listeners.change();
  assert.deepEqual(page.groups(), [{ title: 'Beta League', events: ['Earlier', 'Today'] }]);
  assert.equal(page.status.textContent, 'Showing 2 of 5 events.');
  page.date.checked = true;
  page.league.checked = false;
  page.date.listeners.change();
  assert.deepEqual(page.groups(), [
    { title: 'Upcoming events', events: ['Today'] },
    { title: 'Past events', events: ['Earlier'] },
  ]);

  page.setTime('2026-11-30T05:30:00Z');
  page.document.listeners.visibilitychange();
  assert.deepEqual(page.groups(), [{ title: 'Past events', events: ['Earlier', 'Today'] }]);
  page.filter.value = 'No match';
  page.filter.listeners.change();
  assert.deepEqual(page.groups(), []);
  assert.equal(page.empty.hidden, false);
  assert.equal(page.status.textContent, 'Showing 0 of 5 events.');
  page.filter.value = 'all';
  page.filter.listeners.change();
  assert.equal(page.empty.hidden, true);
  assert.deepEqual(page.groups(), [
    { title: 'Upcoming events', events: ['Later'] },
    { title: 'Past events', events: ['Earlier', 'Ongoing', 'Today', 'Statewide'] },
  ]);
});
