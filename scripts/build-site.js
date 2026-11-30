#!/usr/bin/env node
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const nunjucks = require('nunjucks');

const ROOT = path.resolve(__dirname, '..');
const API_ENDPOINTS = {
  seasons: 'https://ftcregion.com/api/meta/seasons',
  region: 'https://ftcregion.com/api/r/fl',
  news: 'https://ftcregion.com/api/r/fl/news',
  events: 'https://ftcregion.com/api/r/fl/events',
  leagues: 'https://ftcregion.com/api/r/fl/leagues',
  teams: 'https://ftcregion.com/api/r/fl/teams',
};
const PAGES = {
  'index.html': '.',
  'leagues.html': 'leagues',
  'events.html': 'events',
  'teams.html': 'teams',
};

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function fetchData({ fetchImpl = fetch, token = process.env.DATA_API_TOKEN } = {}) {
  const headers = { Accept: 'application/json', 'User-Agent': 'github-actions-site-builder' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const data = {};
  for (const [key, url] of Object.entries(API_ENDPOINTS)) {
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`${key} API request failed: HTTP ${response.status}`);
    const payload = await response.json();
    if (!isObject(payload) || payload.success !== true) {
      throw new Error(`${key} API request failed: ${JSON.stringify(payload?.errors)}`);
    }
    if (!isObject(payload.data)) {
      throw new Error(`${key} API response did not contain an object in 'data'.`);
    }
    data[key] = payload.data;
  }
  return data;
}

function canonicalJson(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  throw new TypeError('Data contains a value that cannot be represented in JSON.');
}

function dataHash(data) {
  return crypto.createHash('sha256').update(canonicalJson(data), 'utf8').digest('hex');
}

function collectionItems(payload, name) {
  if (!isObject(payload) || !Array.isArray(payload[name])) {
    throw new Error(`API data did not contain a '${name}' list.`);
  }
  return payload[name];
}

function dateParts(value) {
  const match = typeof value === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid ISO date: ${value}`);
  const [, year, month, day] = match;
  const parsed = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (Number.isNaN(parsed.valueOf()) || parsed.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) {
    throw new Error(`Invalid ISO date: ${value}`);
  }
  return { month: parsed.toLocaleString('en-US', { month: 'long', timeZone: 'UTC' }), day: Number(day), year };
}

function formatDateLabel(value) {
  const { month, day, year } = dateParts(value);
  return `${month} ${day}, ${year}`;
}

function formatDateTimeLabel(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value) ||
      Number.isNaN(Date.parse(value))) {
    throw new Error(`Invalid ISO datetime: ${value}`);
  }
  return formatDateLabel(value.slice(0, 10));
}

const mapLeagueCodes = new Set(['AC', 'FN', 'GC', 'NE', 'OR', 'RO', 'SC', 'SF', 'SW']);

function prepareLeague(league, season) {
  if (typeof league.code !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/i.test(league.code)) {
    throw new Error(`Invalid league code for ${league.name}: ${league.code}`);
  }
  const mapCode = league.code.toUpperCase();
  return {
    ...league,
    map_code: mapLeagueCodes.has(mapCode) ? mapCode : null,
    league_url: `https://ftcregion.com/s/${season}/r/fl/l/${encodeURIComponent(league.code)}`,
  };
}

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

async function renderSite(data, outputDir) {
  const hash = dataHash(data);
  const seasons = collectionItems(data.seasons, 'seasons');
  const news = collectionItems(data.news, 'news');
  const leagues = collectionItems(data.leagues, 'leagues');
  const allEvents = collectionItems(data.events, 'events');
  const teams = [...collectionItems(data.teams, 'teams')].sort((a, b) => a.number - b.number);
  if (!isObject(data.region) || !isObject(data.region.stats)) {
    throw new Error("Region API data did not contain a 'stats' object.");
  }
  const stats = data.region.stats;
  if (!Object.hasOwn(stats, 'league_count')) throw new Error("Region stats did not contain 'league_count'.");
  if (!seasons.length) throw new Error('Seasons API data did not contain any seasons.');
  const currentSeason = seasons.reduce((latest, season) => season.year > latest.year ? season : latest);
  if (!Number.isInteger(currentSeason.year) || currentSeason.year < 1) {
    throw new Error('Current season has an invalid year.');
  }
  const events = allEvents.filter(event => event.season === currentSeason.year)
    .sort((a, b) => compareStrings(a.date_start, b.date_start));
  const latestNews = [...news].sort((a, b) => compareStrings(b.sent_at, a.sent_at)).slice(0, 3);
  const mappedLeagues = leagues.map(league => prepareLeague(league, currentSeason.year))
    .sort((a, b) => compareStrings(a.name.toLowerCase(), b.name.toLowerCase()));
  const eventLeagues = [...new Set(events.map(event => event.league?.name || 'Statewide'))]
    .sort((a, b) => compareStrings(a.toLowerCase(), b.toLowerCase()));
  const teamLeagues = [...new Map(teams.filter(team => team.league)
    .map(team => [team.league.code, team.league])).values()]
    .sort((a, b) => compareStrings(a.name.toLowerCase(), b.name.toLowerCase()));
  const hasUnassignedTeams = teams.some(team => !team.league);
  const env = new nunjucks.Environment(new nunjucks.FileSystemLoader(path.join(ROOT, 'templates')), {
    autoescape: true,
    throwOnUndefined: false,
  });
  env.addFilter('date_label', formatDateLabel);
  env.addFilter('date_parts', dateParts);
  env.addFilter('date_time_label', formatDateTimeLabel);

  await fs.mkdir(outputDir, { recursive: true });
  await fs.rm(path.join(outputDir, 'assets'), { recursive: true, force: true });
  await fs.rm(path.join(outputDir, 'start'), { recursive: true, force: true });
  await fs.rm(path.join(outputDir, 'get-involved'), { recursive: true, force: true });
  await fs.cp(path.join(ROOT, 'static'), path.join(outputDir, 'assets'), { recursive: true });
  await fs.copyFile(path.join(ROOT, 'static', 'favicon.ico'), path.join(outputDir, 'favicon.ico'));
  for (const [template, route] of Object.entries(PAGES)) {
    const pageDir = path.join(outputDir, route);
    await fs.mkdir(pageDir, { recursive: true });
    const html = env.render(`pages/${template}`, {
      events, leagues: mappedLeagues, news: latestNews, event_leagues: eventLeagues,
      teams, team_leagues: teamLeagues, has_unassigned_teams: hasUnassignedTeams,
      region: data.region, stats, current_season: currentSeason,
      league_count: stats.league_count,
      league_word: stats.league_count === 1 ? 'league' : 'leagues',
      page_dir: route === '.' ? '.' : '..',
      active_page: path.parse(template).name, data_hash: hash,
    });
    await fs.writeFile(path.join(pageDir, 'index.html'), html, 'utf8');
  }
  await fs.rm(path.join(outputDir, 'app.js'), { force: true });
  await fs.writeFile(path.join(outputDir, 'data-hash.txt'), `${hash}\n`, 'ascii');
  await fs.writeFile(path.join(outputDir, '.nojekyll'), '', 'ascii');
}

async function main(args) {
  const [command = 'build', file, ...extra] = args;
  if (extra.length || !['fetch', 'hash', 'build'].includes(command) ||
      (command !== 'build' && !file)) {
    throw new Error('Usage: node scripts/build-site.js [build [snapshot.json] | fetch snapshot.json | hash snapshot.json]');
  }
  if (command === 'fetch') {
    const data = await fetchData();
    await fs.writeFile(file, `${JSON.stringify(data)}\n`, 'utf8');
  } else {
    const data = file ? JSON.parse(await fs.readFile(file, 'utf8')) : await fetchData();
    if (command === 'hash') console.log(dataHash(data));
    else await renderSite(data, path.join(ROOT, 'docs'));
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { API_ENDPOINTS, canonicalJson, dataHash, fetchData, formatDateLabel, formatDateTimeLabel, renderSite };
