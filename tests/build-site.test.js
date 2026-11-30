'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const test = require('node:test');
const {
  API_ENDPOINTS, canonicalJson, dataHash, fetchData, formatDateLabel, formatDateTimeLabel,
  renderSite,
} = require('../scripts/build-site');

function fixture() {
  return {
    seasons: { seasons: [
      { name: 'Older Season', year: 2025 },
      { name: 'Current Season', year: 2026, kickoff: '2026-09-12' },
    ] },
    region: { name: 'Florida', stats: { event_count: 2, league_count: 1, team_count: 12 } },
    news: { news: [
      { url: 'https://example.com/old', subject: 'Old news', sent_at: '2026-09-10T12:00:00Z' },
      { url: 'https://example.com/news', subject: 'Season Update', sent_at: '2026-09-13T22:11:59Z', preview_text: 'Important dates.' },
    ] },
    events: { events: [
      { name: 'Older Event', season: 2025, date_start: '2025-09-12' },
      { name: 'Regional Event', url: 'https://example.com/event', season: 2026,
        date_start: '2026-10-10', date_end: '2026-10-11',
        location: { name: 'Event Center', city: 'Tampa' }, type: 'Tournament',
        format: 'Traditional', league: { name: 'Example League' } },
      { name: 'Statewide Event', url: 'https://example.com/state', season: 2026,
        date_start: '2026-09-20', date_end: null, type: 'Meet', league: null },
    ] },
    leagues: { leagues: [
      { code: 'EX', name: '<Example League>', remote: false, location: 'Central Florida',
        stats: { event_count: 2, team_count: 12 } },
    ] },
    teams: { teams: [
      { number: 1234, name: 'Team <One>', url: 'https://example.com/team/1234',
        location: { city: 'Tampa' }, league: { code: 'EX', name: '<Example League>' }, rookie_year: 2007 },
      { number: 20, name: 'Unaffiliated', url: 'https://example.com/team/20',
        location: null, league: null, rookie_year: null },
      { number: 101, name: 'Another team', url: 'https://example.com/team/101',
        location: { city: 'Orlando' }, league: { code: 'EX', name: '<Example League>' } },
    ] },
  };
}

async function temporaryDirectory(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-site-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

test('fetches all endpoints with headers and extracts their data', async () => {
  const expected = fixture();
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, options });
    const key = Object.keys(API_ENDPOINTS).find(name => API_ENDPOINTS[name] === url);
    return { ok: true, json: async () => ({ success: true, data: expected[key] }) };
  };
  assert.deepEqual(await fetchData({ fetchImpl, token: 'test-token' }), expected);
  assert.deepEqual(calls.map(call => call.url), Object.values(API_ENDPOINTS));
  for (const { options } of calls) {
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(options.headers.Accept, 'application/json');
    assert.ok(options.signal instanceof AbortSignal);
  }
});

test('rejects unsuccessful, malformed, and HTTP API responses', async () => {
  for (const [response, message] of [
    [{ ok: false, status: 503 }, /seasons API request failed: HTTP 503/],
    [{ ok: true, json: async () => ({ success: false, errors: ['unavailable'] }) }, /seasons API request failed.*unavailable/],
    [{ ok: true, json: async () => ({ success: true, data: [] }) }, /seasons API response did not contain an object/],
    [{ ok: true, json: async () => { throw new SyntaxError('invalid JSON'); } }, /invalid JSON/],
  ]) {
    await assert.rejects(fetchData({ fetchImpl: async () => response, token: '' }), message);
  }
});

test('hash is canonical for object keys but preserves arrays and values', () => {
  const a = { z: [1, 2], a: { y: 2, x: '<é>' } };
  const b = { a: { x: '<é>', y: 2 }, z: [1, 2] };
  assert.equal(canonicalJson(a), '{"a":{"x":"<é>","y":2},"z":[1,2]}');
  assert.equal(dataHash(a), dataHash(b));
  assert.notEqual(dataHash(a), dataHash({ ...a, z: [2, 1] }));
  assert.equal(dataHash(a), crypto.createHash('sha256').update(canonicalJson(a)).digest('hex'));
  assert.throws(() => canonicalJson({ value: NaN }), /cannot be represented/);
});

test('formats source-local dates', () => {
  assert.equal(formatDateTimeLabel('2026-09-13T23:59:59-05:00'), 'September 13, 2026');
  assert.throws(() => formatDateTimeLabel('2026-09-13Tinvalid'), /Invalid ISO datetime/);
  assert.throws(() => formatDateLabel('2026-02-30'), /Invalid ISO date/);
});

test('renders all routes, assets, current events, news, escaped content and data hash', async t => {
  const dir = await temporaryDirectory(t);
  await fs.writeFile(path.join(dir, 'app.js'), 'legacy');
  await fs.mkdir(path.join(dir, 'assets'));
  await fs.writeFile(path.join(dir, 'assets', 'removed.css'), 'stale');
  await fs.mkdir(path.join(dir, 'start'), { recursive: true });
  await fs.writeFile(path.join(dir, 'start/index.html'), 'stale start page');
  await fs.mkdir(path.join(dir, 'get-involved'), { recursive: true });
  await fs.writeFile(path.join(dir, 'get-involved/index.html'), 'stale get involved page');
  const data = fixture();
  await renderSite(data, dir);
  const read = file => fs.readFile(path.join(dir, file), 'utf8');
  const [home, leagues, events, teams, css, js, hash] = await Promise.all([
    read('index.html'), read('leagues/index.html'), read('events/index.html'), read('teams/index.html'),
    read('assets/site.css'),
    read('assets/site.js'), read('data-hash.txt'),
  ]);
  assert.ok(home.includes(`<meta name="source-data-hash" content="${dataHash(data)}">`));
  assert.ok(home.includes('href="./favicon.ico"'));
  for (const text of ['Florida FIRST Tech Challenge', 'Current Season', '<dd>12</dd>',
    'href="./assets/site.css"', 'Season Update', 'Regional Event', 'data-home-event-card']) {
    assert.ok(home.includes(text), text);
  }
  for (const html of [leagues, events, teams]) {
    assert.ok(html.includes('href="../favicon.ico"'));
  }
  assert.match(home, /<img class="hero__image" src="\.\/assets\/header\.jpg" alt="A competition robot on the playing field"/);
  assert.match(css, /\.hero__image\s*\{[^}]*object-fit:\s*cover\s*;[^}]*object-position:\s*top left\s*;/);
  const footer = home.match(/<footer class="site-footer">([\s\S]*?)<\/footer>/)?.[1];
  assert.ok(footer);
  assert.match(footer, /<h2 class="site-footer__partners-heading">Thank you to our supporters<\/h2>\s*<nav class="site-footer__partners"/);
  assert.equal((footer.match(/class="site-footer__partner"/g) || []).length, 4);
  assert.match(css, /\.site-footer__partner\s*\{[^}]*background:\s*transparent\s*;/);
  for (const text of ['site-footer__partners', 'site-footer__sitemap', 'site-footer__note',
    'src="./assets/ftc.svg"', 'src="./assets/partners/rtx.svg"',
    'src="./assets/partners/visit-central-florida.svg"',
    'src="./assets/partners/infinity-insurance-agency.svg"',
    'href="https://www.firstinspires.org/programs/ftc/"',
    'href="https://www.firstinspires.org/programs/ftc/game-and-season#widget_1752167856927"',
    'href="https://docs.flfirst.org/sponsors/visit-central-florida/"',
    'href="https://docs.flfirst.org/sponsors/infinity-insurance-agency/"',
    'href="./leagues/"', 'href="./events/"', 'href="./teams/"',
    'href="https://www.zeffy.com/en-US/donation-form/florida-first-tech-challenge"',
    'Donate', 'Orlando Robotics Foundation', 'formerly also known as FTC®',
    'For Inspiration and Recognition of Science and Technology (FIRST)']) {
    assert.ok(footer.includes(text), text);
  }
  assert.ok(footer.indexOf('site-footer__partners') < footer.indexOf('site-footer__sitemap'));
  assert.ok(footer.indexOf('site-footer__sitemap') < footer.indexOf('site-footer__note'));
  for (const html of [leagues, events, teams]) {
    assert.equal((html.match(/class="site-footer__partner"/g) || []).length, 4);
    assert.ok(html.includes('src="../assets/ftc.svg"'));
    assert.ok(html.includes('src="../assets/partners/visit-central-florida.svg"'));
    assert.ok(html.includes('src="../assets/partners/infinity-insurance-agency.svg"'));
  }
  assert.ok(home.indexOf('Season Update') < home.indexOf('Old news'));
  for (const text of ['&lt;Example League&gt;', 'Florida league areas by county',
    'href="../assets/florida-counties.svg"', '2025 areas', 'with subsequent updates', 'Shared, unaffiliated, and unlisted counties are gray',
    'href="../assets/site.css"', 'href="../events/"', 'href="https://ftcregion.com/s/2026/r/fl/l/EX"']) {
    assert.ok(leagues.includes(text), text);
  }
  for (const text of ['Regional Event', '2026-10-10', 'Event Center', 'Example League League',
    'data-event-league-filter', 'Statewide event', 'data-event-date-end="2026-09-20"',
    'data-event-controls hidden', 'value="date" checked', 'value="league"']) {
    assert.ok(events.includes(text), text);
  }
  assert.match(events, /<section class="section section--dark page-intro">[\s\S]*?<h1>Florida events\.<\/h1>[\s\S]*?data-event-controls hidden[\s\S]*?<\/section>\s*<section class="section" aria-label="Event schedule">/);
  assert.doesNotMatch(events, /Full schedule|full-schedule-title|events this season\./);
  for (const html of [home, events]) {
    assert.match(html, /<a class="event-card[^"]*"[\s\S]*?href="https:\/\/example\.com\/event" target="_blank" rel="noopener" aria-label="Regional Event"[\s\S]*?data-event-card[\s\S]*?<h3>Regional Event<\/h3>[\s\S]*?<\/a>/);
    assert.match(html, /<time datetime="2026-10-10">October 10, 2026<\/time> through <time datetime="2026-10-11">October 11, 2026<\/time>/);
    assert.match(html, /<span class="event-card__date-month">October<\/span>\s*<span class="event-card__date-day event-card__date-day--range">10–11<\/span>\s*<span class="event-card__date-year">2026<\/span>/);
    assert.match(html, /<time datetime="2026-09-20">September 20, 2026<\/time>/);
    assert.match(html, /<span class="event-card__date-month">September<\/span>\s*<span class="event-card__date-day">20<\/span>\s*<span class="event-card__date-year">2026<\/span>/);
  }
  assert.ok(events.indexOf('Statewide Event') < events.indexOf('Regional Event'));
  assert.ok(!events.includes('Older Event'));
  for (const text of ['href="../teams/"', 'aria-current="page">Teams',
    'data-team-controls hidden', 'value="league:EX">&lt;Example League&gt;',
    'value="unassigned">No league assigned', 'data-team-league="unassigned"',
    'href="https://example.com/team/1234"', 'Team &lt;One&gt;', 'Tampa · &lt;Example League&gt;']) {
    assert.ok(teams.includes(text), text);
  }
  assert.ok(home.includes('href="./teams/"'));
  assert.match(teams, /<span class="team-list__number">#1234<\/span>\s*<span class="team-list__since">est. 2007<\/span>/);
  assert.match(teams, /<span class="team-list__number">#20<\/span>\s*<\/span>/);
  assert.match(teams, /<span class="team-list__number">#101<\/span>\s*<\/span>/);
  assert.ok(teams.indexOf('#20') < teams.indexOf('#101'));
  assert.ok(teams.indexOf('#101') < teams.indexOf('#1234'));
  assert.deepEqual(data.teams.teams.map(team => team.number), [1234, 20, 101]);
  assert.equal((teams.match(/value="league:EX"/g) || []).length, 1);
  assert.ok(css.includes('.hero'));
  assert.ok(js.includes('data-home-event-list'));
  assert.ok(js.includes('data-event-league-filter'));
  assert.deepEqual(await fs.readFile(path.join(dir, 'favicon.ico')),
    await fs.readFile(path.join(__dirname, '../static/favicon.ico')));
  assert.equal(await read('assets/florida-counties.svg'), await fs.readFile(path.join(__dirname, '../static/florida-counties.svg'), 'utf8'));
  for (const asset of ['header.jpg', 'ftc.svg', 'partners/rtx.svg',
    'partners/visit-central-florida.svg', 'partners/infinity-insurance-agency.svg']) {
    assert.deepEqual(await fs.readFile(path.join(dir, 'assets', asset)),
      await fs.readFile(path.join(__dirname, '../static', asset)));
  }
  assert.equal(hash, `${dataHash(data)}\n`);
  assert.equal(await read('.nojekyll'), '');
  await assert.rejects(fs.stat(path.join(dir, 'app.js')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(dir, 'assets', 'removed.css')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(dir, 'start/index.html')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(dir, 'get-involved/index.html')), { code: 'ENOENT' });
});

test('county map is copied and rendered with current league cards', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.leagues.leagues = [
    { code: 'SC', name: 'Space Coast', location: 'East coast', remote: false, stats: { team_count: 7, event_count: 3 } },
    { code: 'SW', name: 'Southwest', location: 'Southern Gulf Coast', remote: true, stats: { team_count: 5, event_count: 2 } },
    { code: 'new-league', name: '<New League>', location: 'Elsewhere', remote: false, stats: { team_count: 1, event_count: 0 } },
  ];
  await renderSite(data, dir);
  const html = await fs.readFile(path.join(dir, 'leagues/index.html'), 'utf8');
  const asset = await fs.readFile(path.join(dir, 'assets/florida-counties.svg'), 'utf8');
  assert.equal(asset, await fs.readFile(path.join(__dirname, '../static/florida-counties.svg'), 'utf8'));
  for (const text of ['href="../assets/florida-counties.svg"', '2025 areas', 'with subsequent updates',
    'Shared, unaffiliated, and unlisted counties are gray',
    'class="league-card league-color--SC" href="https://ftcregion.com/s/2026/r/fl/l/SC"',
    'class="league-card league-color--SW" href="https://ftcregion.com/s/2026/r/fl/l/SW"',
    'class="league-card" href="https://ftcregion.com/s/2026/r/fl/l/new-league"',
    '&lt;New League&gt;', 'Map color not available', 'Remote league', '7 teams · 3 events']) {
    assert.ok(html.includes(text), text);
  }
  assert.equal((html.match(/class="league-card(?: |")/g) || []).length, 3);
  assert.doesNotMatch(html, /data-league-select|league-preview|league-marker|Choose a league|All Florida leagues/);
});

test('county map uses league assignments and matching card colors', async () => {
  const svg = await fs.readFile(path.join(__dirname, '../static/florida-counties.svg'), 'utf8');
  const css = await fs.readFile(path.join(__dirname, '../static/site.css'), 'utf8');
  const expected = [
    ['AC', '#e88989', 'Bay,Calhoun,Escambia,Franklin,Gadsden,Gulf,Holmes,Jackson,Jefferson,Leon,Liberty,Madison,Okaloosa,Taylor,Walton,Wakulla,Washington,Santa Rosa'],
    ['FN', '#cf91bb', 'Martin,Palm Beach,St. Lucie'],
    ['GC', '#efae70', 'Manatee,Pinellas'],
    ['NE', '#8bb9ec', 'Alachua,Baker,Bradford,Clay,Columbia,Duval,Flagler,Nassau,Putnam,St. Johns,Union'],
    ['OR', '#e7c565', 'Lake,Orange,Osceola,Sumter'],
    ['RO', '#b4a1db', 'Citrus,Hernando,Hillsborough,Pasco,Polk'],
    ['SC', '#7cc9bd', 'Brevard,Volusia'],
    ['SF', '#52b8cd', 'Broward,Miami-Dade,Monroe'],
    ['SW', '#96c879', 'Charlotte,Collier,Lee,Sarasota'],
  ];
  const countyIds = [...svg.matchAll(/<path\s+[^>]*?id="([^"]+)"/gs)].map(match => match[1]);
  assert.equal(countyIds.length, 67);
  assert.equal(new Set(countyIds).size, 67);
  assert.doesNotMatch(svg, /<path\s+[^>]*?style=/s);
  assert.match(svg, /path \{ fill: #a8b7c8;/);
  const svgStyles = svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  const rules = [...svgStyles.matchAll(/([^{}]+)\{\s*fill:\s*(#[0-9a-f]{6});\s*\}/g)];
  const assigned = new Set();
  for (const [code, color, names] of expected) {
    const counties = names.split(',');
    const rule = rules.find(match => match[2] === color);
    assert.ok(rule, `missing ${code} color`);
    const selectors = [...rule[1].matchAll(/\[id="([^"]+)"\]/g)].map(match => match[1]);
    assert.deepEqual(selectors.sort(), counties.sort(), code);
    for (const county of counties) {
      assert.ok(countyIds.includes(county), county);
      assert.ok(!assigned.has(county), `${county} assigned twice`);
      assigned.add(county);
    }
    assert.ok(css.includes(`.league-color--${code} { --league-color: ${color}; }`), code);
  }
  for (const county of ['Seminole', 'Hendry', 'Marion']) {
    assert.ok(countyIds.includes(county));
    assert.ok(!assigned.has(county), `${county} must remain neutral`);
  }
});

test('league cards use their codes for color and current-season links regardless of order', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  const leagues = [
    ['SW', 'Southwest'], ['NE', 'Northeast Florida'], ['FN', 'FIRST United Network'],
    ['AC', 'AeroCoast'], ['GC', 'Gulf Coast'], ['OR', 'Orlando Robotics'],
    ['RO', 'ROBOT'], ['SC', 'Space Coast'], ['SF', 'South Florida'],
  ];
  data.leagues.leagues = leagues.map(([code, name]) => ({
    code, name, location: 'Florida', remote: false,
    stats: { team_count: 1, event_count: 2 },
  }));
  await renderSite(data, dir);
  const html = await fs.readFile(path.join(dir, 'leagues/index.html'), 'utf8');
  for (const [code] of leagues) {
    assert.ok(html.includes(`class="league-card league-color--${code}" href="https://ftcregion.com/s/2026/r/fl/l/${code}"`), code);
  }
  assert.deepEqual([...html.matchAll(/<span class="league-card__name">([^<]+)<\/span>/g)].map(match => match[1]), [
    'AeroCoast', 'FIRST United Network', 'Gulf Coast', 'Northeast Florida',
    'Orlando Robotics', 'ROBOT', 'South Florida', 'Southwest', 'Space Coast',
  ]);
  assert.deepEqual(data.leagues.leagues.map(league => league.code), leagues.map(([code]) => code));
  assert.doesNotMatch(html, /Map color not available/);
});

test('league directory shows an empty state without cards', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.leagues.leagues = [];
  await renderSite(data, dir);
  const html = await fs.readFile(path.join(dir, 'leagues/index.html'), 'utf8');
  assert.match(html, /League information is not available yet/);
  assert.doesNotMatch(html, /class="league-card/);
});

test('league card links reject invalid league codes and season years', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  for (const code of ['', '../invalid', 'bad/code', null]) {
    data.leagues.leagues[0].code = code;
    await assert.rejects(renderSite(data, dir), /Invalid league code/);
  }
  data.leagues.leagues[0].code = 'EX';
  data.seasons.seasons = [{ year: '2026/other' }];
  await assert.rejects(renderSite(data, dir), /invalid year/);
});

test('homepage involvement cards link to their current destinations', async t => {
  const dir = await temporaryDirectory(t);
  await renderSite(fixture(), dir);
  const home = await fs.readFile(path.join(dir, 'index.html'), 'utf8');
  for (const [label, href] of [
    ['Join or Start a Team', 'https://docs.flfirst.org/teams/home/'],
    ['Volunteer at an Event', 'https://www.firstinspires.org/community/volunteers/roles#first_tech_challenge'],
    ['Support the Program', 'https://docs.flfirst.org/sponsors/home/'],
  ]) {
    assert.ok(home.includes(`<a class="card card--dark card--link" href="${href}" aria-label="${label}"><h3>${label}</h3>`), label);
  }
});

test('event date stacks cover same-day, cross-month and cross-year ranges', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  const event = data.events.events[1];
  data.events.events = [
    { ...event, name: 'Same day', date_start: '2026-10-10', date_end: '2026-10-10' },
    { ...event, name: 'Across months', date_start: '2026-10-31', date_end: '2026-11-01' },
    { ...event, name: 'Across years', date_start: '2026-12-31', date_end: '2027-01-01' },
    { ...event, name: 'Same month across years', date_start: '2026-10-31', date_end: '2027-10-01' },
  ];
  await renderSite(data, dir);
  for (const file of ['index.html', 'events/index.html']) {
    const html = await fs.readFile(path.join(dir, file), 'utf8');
    const cards = html.match(/<a class="event-card[\s\S]*?<\/a>/g);
    assert.equal(cards.length, 4);
    const sameDay = cards.find(card => card.includes('>Same day</h3>'));
    assert.match(sameDay, /<time datetime="2026-10-10">October 10, 2026<\/time>/);
    assert.doesNotMatch(sameDay, /through|event-card--date-range/);
    for (const [name, start, end] of [
      ['Across months', ['October', '31', '2026'], ['November', '1', '2026']],
      ['Across years', ['December', '31', '2026'], ['January', '1', '2027']],
      ['Same month across years', ['October', '31', '2026'], ['October', '1', '2027']],
    ]) {
      const card = cards.find(item => item.includes(`>${name}</h3>`));
      assert.match(card, /event-card--date-range/);
      assert.match(card, new RegExp(`<span class="event-card__date-month">${start[0]}</span>\\s*<span class="event-card__date-day">${start[1]}</span>\\s*<span class="event-card__date-year">${start[2]}</span>`));
      assert.match(card, new RegExp(`<span class="event-card__date-month">${end[0]}</span>\\s*<span class="event-card__date-day">${end[1]}</span>\\s*<span class="event-card__date-year">${end[2]}</span>`));
      assert.match(card, /event-card__date-separator/);
      assert.match(card, /<\/time> through <time datetime=/);
    }
  }
});

test('virtual event cards replace the location on the homepage and schedule', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  const event = data.events.events[1];
  data.events.events = [
    { ...event, name: 'Virtual with venue', virtual: true },
    { ...event, name: 'Virtual without venue', virtual: true, location: null },
    { ...event, name: 'In-person event', virtual: false },
    { ...event, name: 'Hybrid event', virtual: false, format: 'Hybrid' },
    { ...event, name: 'No virtual field' },
    { ...event, name: 'No venue', virtual: false, location: null },
  ];
  await renderSite(data, dir);
  for (const file of ['index.html', 'events/index.html']) {
    const html = await fs.readFile(path.join(dir, file), 'utf8');
    const cards = html.match(/<a class="event-card[\s\S]*?<\/a>/g);
    for (const name of ['Virtual with venue', 'Virtual without venue']) {
      const card = cards.find(item => item.includes(`>${name}</h3>`));
      assert.match(card, new RegExp(`aria-label="${name}, virtual event"`));
      assert.match(card, /<p class="event-card__location">Virtual event<\/p>/);
      assert.doesNotMatch(card, /Event Center|Tampa/);
    }
    for (const name of ['In-person event', 'Hybrid event', 'No virtual field']) {
      const card = cards.find(item => item.includes(`>${name}</h3>`));
      assert.match(card, /Event Center · Tampa/);
      assert.doesNotMatch(card, /Virtual event/);
    }
    const noVenue = cards.find(item => item.includes('>No venue</h3>'));
    assert.doesNotMatch(noVenue, /event-card__location/);
  }
});

test('empty collections show empty states and plural league count', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.region.stats.league_count = 2;
  data.events.events = [];
  data.news.news = [];
  data.leagues.leagues = [];
  data.teams.teams = [];
  await renderSite(data, dir);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /<dt>Local leagues<\/dt><dd>2<\/dd>/);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /There is no news available yet/);
  const events = await fs.readFile(path.join(dir, 'events/index.html'), 'utf8');
  assert.match(events, /Event information is not available yet/);
  assert.doesNotMatch(events, /data-event-controls/);
  assert.match(await fs.readFile(path.join(dir, 'leagues/index.html'), 'utf8'), /League information is not available yet/);
  const teams = await fs.readFile(path.join(dir, 'teams/index.html'), 'utf8');
  assert.match(teams, /Team information is not available yet/);
  assert.doesNotMatch(teams, /data-team-controls|data-team-list/);
});

test('invalid required data fails explicitly', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.seasons.seasons = [];
  await assert.rejects(renderSite(data, dir), /did not contain any seasons/);
  data.seasons.seasons = [{ year: 2026 }];
  data.events.events = null;
  await assert.rejects(renderSite(data, dir), /did not contain a 'events' list/);
  data.events.events = [];
  data.teams.teams = null;
  await assert.rejects(renderSite(data, dir), /did not contain a 'teams' list/);
});

test('hash command reads the same snapshot used by rendering', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  const file = path.join(dir, 'snapshot.json');
  await fs.writeFile(file, JSON.stringify(data));
  const hash = execFileSync(process.execPath, [path.join(__dirname, '../scripts/build-site.js'), 'hash', file], { encoding: 'utf8' });
  await renderSite(data, dir);
  assert.equal(hash, await fs.readFile(path.join(dir, 'data-hash.txt'), 'utf8'));
});

test('workflow only builds when data changed, on source pushes, or on first deployment', async t => {
  const dir = await temporaryDirectory(t);
  const workflow = await fs.readFile(path.join(__dirname, '../.github/workflows/update-site.yml'), 'utf8');
  const match = workflow.match(/id: deployment_check[\s\S]*?        run: \|\n([\s\S]*?)(?=\n      - name:)/);
  assert.ok(match, 'deployment check script exists');
  const script = match[1].split('\n').map(line => line.replace(/^          /, '')).join('\n');
  assert.match(workflow, /name: Build the site\n        if: steps\.deployment_check\.outputs\.deploy == 'true'/);
  assert.match(workflow, /outputs:\n      deploy: \$\{\{ steps\.deployment_check\.outputs\.deploy \}\}/);
  assert.match(workflow, /deploy:\n    needs: update\n    if: needs\.update\.outputs\.deploy == 'true'\n    runs-on: ubuntu-latest\n    environment:\n      name: github-pages\n      url: \$\{\{ steps\.deployment\.outputs\.page_url \}\}\n    steps:\n      - name: Deploy to GitHub Pages\n        id: deployment\n        uses: actions\/deploy-pages@v5/);
  await fs.writeFile(path.join(dir, 'site-data.json'), JSON.stringify(fixture()));
  await fs.writeFile(path.join(dir, 'curl'), '#!/bin/sh\nfor arg do :; done\nprintf "%s\\n" "$arg" > "$MOCK_CURL_URL_FILE"\n[ "$MOCK_CURL_FAIL" != true ] || exit 22\nprintf "%s\\n" "$MOCK_HASH"\n', { mode: 0o755 });
  const output = path.join(dir, 'output');
  const curlUrl = path.join(dir, 'curl-url');
  for (const [event, url, hash, fail, expected] of [
    ['schedule', 'https://example.com/site/', dataHash(fixture()), 'false', 'false'],
    ['workflow_dispatch', 'https://example.com', 'different', 'false', 'true'],
    ['push', 'https://example.com', dataHash(fixture()), 'false', 'true'],
    ['schedule', '', '', 'false', 'true'],
    ['schedule', 'https://example.com', '', 'true', 'true'],
  ]) {
    await fs.writeFile(output, '');
    execFileSync('bash', ['-e', '-c', script], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_OUTPUT: output,
        GITHUB_EVENT_NAME: event, PUBLISHED_SITE_URL: url, MOCK_HASH: hash, MOCK_CURL_FAIL: fail,
        MOCK_CURL_URL_FILE: curlUrl },
    });
    assert.equal(await fs.readFile(output, 'utf8'), `deploy=${expected}\n`);
    if (event !== 'push' && url) {
      assert.equal(await fs.readFile(curlUrl, 'utf8'), `${url.replace(/\/$/, '')}/data-hash.txt\n`);
    }
  }
});
