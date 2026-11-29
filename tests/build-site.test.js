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
  leagueMapPosition, renderSite,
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

test('formats source-local dates and maps known and unknown leagues', () => {
  assert.equal(formatDateTimeLabel('2026-09-13T23:59:59-05:00'), 'September 13, 2026');
  assert.throws(() => formatDateTimeLabel('2026-09-13Tinvalid'), /Invalid ISO datetime/);
  assert.throws(() => formatDateLabel('2026-02-30'), /Invalid ISO date/);
  assert.deepEqual(leagueMapPosition({ name: 'Space Coast' }, 0), [141, 63]);
  assert.deepEqual(leagueMapPosition({ name: 'Unknown' }, 5), [70, 62]);
});

test('renders all routes, assets, current events, news, escaped content and data hash', async t => {
  const dir = await temporaryDirectory(t);
  await fs.writeFile(path.join(dir, 'app.js'), 'legacy');
  await fs.mkdir(path.join(dir, 'assets'));
  await fs.writeFile(path.join(dir, 'assets', 'removed.css'), 'stale');
  const data = fixture();
  await renderSite(data, dir);
  const read = file => fs.readFile(path.join(dir, file), 'utf8');
  const [home, leagues, events, start, involved, css, js, hash] = await Promise.all([
    read('index.html'), read('leagues/index.html'), read('events/index.html'),
    read('start/index.html'), read('get-involved/index.html'), read('assets/site.css'),
    read('assets/site.js'), read('.data-hash'),
  ]);
  assert.ok(home.includes(`<meta name="source-data-hash" content="${dataHash(data)}">`));
  for (const text of ['Florida has 1 league.', 'Current Season', '<dd>12</dd>',
    'href="./assets/site.css"', 'Season Update', 'Regional Event', 'data-home-event-card']) {
    assert.ok(home.includes(text), text);
  }
  assert.ok(home.indexOf('Season Update') < home.indexOf('Old news'));
  for (const text of ['&lt;Example League&gt;', 'data-league-select=', 'Approximate Florida league locations',
    'href="../assets/site.css"', 'href="../events/"', 'aria-pressed="true"']) {
    assert.ok(leagues.includes(text), text);
  }
  for (const text of ['Regional Event', '2026-10-10', 'Event Center', 'Example League League',
    'data-event-league-filter', 'Statewide event', 'data-event-date-end="2026-09-20"']) {
    assert.ok(events.includes(text), text);
  }
  for (const html of [home, events]) {
    assert.match(html, /<a class="event-card[^"]*"[\s\S]*?href="https:\/\/example\.com\/event" target="_blank" rel="noopener" aria-label="Regional Event"[\s\S]*?data-event-card[\s\S]*?<h3>Regional Event<\/h3>[\s\S]*?<\/a>/);
    assert.match(html, /<time datetime="2026-10-10">October 10, 2026<\/time> through <time datetime="2026-10-11">October 11, 2026<\/time>/);
    assert.match(html, /<span class="event-card__date-month">October<\/span>\s*<span class="event-card__date-day event-card__date-day--range">10–11<\/span>\s*<span class="event-card__date-year">2026<\/span>/);
    assert.match(html, /<time datetime="2026-09-20">September 20, 2026<\/time>/);
    assert.match(html, /<span class="event-card__date-month">September<\/span>\s*<span class="event-card__date-day">20<\/span>\s*<span class="event-card__date-year">2026<\/span>/);
  }
  assert.ok(events.indexOf('Statewide Event') < events.indexOf('Regional Event'));
  assert.ok(!events.includes('Older Event'));
  for (const text of ['Start a Team', 'Team checklist', 'Event Ready', 'href="../get-involved/"']) assert.ok(start.includes(text), text);
  for (const text of ['SPONSOR · DONOR', 'Email AJ Foster', 'Florida sponsor guide']) assert.ok(involved.includes(text), text);
  assert.ok(css.includes('.hero'));
  assert.ok(js.includes('data-home-event-list'));
  assert.ok(js.includes('data-event-league-filter'));
  assert.equal(hash, `${dataHash(data)}\n`);
  assert.equal(await read('.nojekyll'), '');
  await assert.rejects(fs.stat(path.join(dir, 'app.js')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(path.join(dir, 'assets', 'removed.css')), { code: 'ENOENT' });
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

test('empty collections show empty states and plural league count', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.region.stats.league_count = 2;
  data.events.events = [];
  data.news.news = [];
  data.leagues.leagues = [];
  await renderSite(data, dir);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /Florida has 2 leagues\./);
  assert.match(await fs.readFile(path.join(dir, 'index.html'), 'utf8'), /There is no news available yet/);
  assert.match(await fs.readFile(path.join(dir, 'events/index.html'), 'utf8'), /Event information is not available yet/);
  assert.match(await fs.readFile(path.join(dir, 'leagues/index.html'), 'utf8'), /League information is not available yet/);
});

test('invalid required data fails explicitly', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  data.seasons.seasons = [];
  await assert.rejects(renderSite(data, dir), /did not contain any seasons/);
  data.seasons.seasons = [{ year: 2026 }];
  data.events.events = null;
  await assert.rejects(renderSite(data, dir), /did not contain a 'events' list/);
});

test('hash command reads the same snapshot used by rendering', async t => {
  const dir = await temporaryDirectory(t);
  const data = fixture();
  const file = path.join(dir, 'snapshot.json');
  await fs.writeFile(file, JSON.stringify(data));
  const hash = execFileSync(process.execPath, [path.join(__dirname, '../scripts/build-site.js'), 'hash', file], { encoding: 'utf8' });
  await renderSite(data, dir);
  assert.equal(hash, await fs.readFile(path.join(dir, '.data-hash'), 'utf8'));
});

test('workflow only builds when data changed, on source pushes, or on first deployment', async t => {
  const dir = await temporaryDirectory(t);
  const workflow = await fs.readFile(path.join(__dirname, '../.github/workflows/update-site.yml'), 'utf8');
  const match = workflow.match(/id: deployment_check[\s\S]*?        run: \|\n([\s\S]*?)(?=\n      - name:)/);
  assert.ok(match, 'deployment check script exists');
  const script = match[1].split('\n').map(line => line.replace(/^          /, '')).join('\n');
  assert.match(workflow, /name: Build the site\n        if: steps\.deployment_check\.outputs\.deploy == 'true'/);
  await fs.writeFile(path.join(dir, 'site-data.json'), JSON.stringify(fixture()));
  await fs.writeFile(path.join(dir, 'curl'), '#!/bin/sh\n[ "$MOCK_CURL_FAIL" != true ] || exit 22\nprintf "%s\\n" "$MOCK_HASH"\n', { mode: 0o755 });
  const output = path.join(dir, 'output');
  for (const [event, url, hash, fail, expected] of [
    ['schedule', 'https://example.com', dataHash(fixture()), 'false', 'false'],
    ['workflow_dispatch', 'https://example.com', 'different', 'false', 'true'],
    ['push', 'https://example.com', dataHash(fixture()), 'false', 'true'],
    ['schedule', '', '', 'false', 'true'],
    ['schedule', 'https://example.com', '', 'true', 'true'],
  ]) {
    await fs.writeFile(output, '');
    execFileSync('bash', ['-e', '-c', script], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_OUTPUT: output,
        GITHUB_EVENT_NAME: event, PUBLISHED_SITE_URL: url, MOCK_HASH: hash, MOCK_CURL_FAIL: fail },
    });
    assert.equal(await fs.readFile(output, 'utf8'), `deploy=${expected}\n`);
  }
});
