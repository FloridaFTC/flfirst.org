'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { watchSite, serveSite } = require('../scripts/watch-site');

async function waitFor(predicate) {
  const deadline = Date.now() + 5000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for watcher');
    await delay(20);
  }
}

test('builds initially and watches nested edits, additions, and removals', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-watch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const nested = path.join(dir, 'nested');
  await fs.mkdir(nested);
  const file = path.join(nested, 'example.html');
  await fs.writeFile(file, 'original');
  const calls = [];
  const data = { snapshot: true };
  const watcher = await watchSite({
    data, directories: [dir], outputDir: 'output', debounceMs: 25,
    log: { log() {}, error: assert.fail },
    render: async (received, output) => {
      assert.equal(received, data);
      assert.equal(output, 'output');
      calls.push(await fs.readdir(nested));
    },
  });
  t.after(() => watcher.close());
  assert.equal(calls.length, 1);
  await fs.writeFile(file, 'updated');
  await waitFor(() => calls.length >= 2);
  await fs.writeFile(path.join(nested, 'added.html'), 'added');
  await waitFor(() => calls.some(files => files.includes('added.html')));
  await fs.unlink(file);
  await waitFor(() => calls.some(files => !files.includes('example.html')));
});

test('queues edits during a build and recovers after a failed rebuild', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-watch-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let release;
  let active = 0;
  let calls = 0;
  const errors = [];
  const watcher = await watchSite({
    data: {}, directories: [dir], outputDir: 'output', debounceMs: 20,
    log: { log() {}, error: (...args) => errors.push(args) },
    render: async () => {
      assert.equal(++active, 1, 'builds must not overlap');
      calls++;
      try {
        if (calls === 2) await new Promise(resolve => { release = resolve; });
        if (calls === 3) throw new Error('broken template');
      } finally {
        active--;
      }
    },
  });
  t.after(() => watcher.close());
  await fs.writeFile(path.join(dir, 'first'), '1');
  await waitFor(() => release);
  await fs.writeFile(path.join(dir, 'second'), '2');
  await delay(100);
  release();
  await waitFor(() => errors.length === 1);
  assert.match(String(errors[0][1]), /broken template/);
  await fs.writeFile(path.join(dir, 'third'), '3');
  await waitFor(() => calls >= 4);
});

test('initial build and watcher setup failures are reported', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-watch-'));
  try {
    await assert.rejects(watchSite({
      data: {}, directories: [dir], outputDir: 'output',
      render: async () => { throw new Error('initial build failed'); },
    }), /initial build failed/);
    await assert.rejects(watchSite({
      data: {}, directories: [path.join(dir, 'missing')], outputDir: 'output',
    }), { code: 'ENOENT' });
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('serves the initial build and reloads only after successful rebuilds', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-serve-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'source');
  const output = path.join(dir, 'output');
  await fs.mkdir(source);
  await fs.mkdir(output);
  const input = path.join(source, 'index.html');
  await fs.writeFile(input, 'initial content');
  const browser = require('browser-sync').create();
  const reload = browser.reload;
  let reloads = 0;
  browser.reload = (...args) => { reloads++; return reload(...args); };
  const errors = [];
  const server = await serveSite({
    data: {}, directories: [source], outputDir: output, debounceMs: 25,
    log: { log() {}, error: (...args) => errors.push(args) },
    render: async () => {
      const content = await fs.readFile(input, 'utf8');
      if (content === 'broken') throw new Error('render failure');
      await fs.writeFile(path.join(output, 'index.html'), content);
    },
  }, browser);
  t.after(() => server.close());
  const url = `http://localhost:${browser.getOption('port')}/`;
  assert.match(await (await fetch(url)).text(), /initial content/);
  assert.equal(reloads, 0);
  await fs.writeFile(input, 'updated content');
  await waitFor(() => reloads === 1);
  assert.match(await (await fetch(url)).text(), /updated content/);
  await fs.writeFile(input, 'broken');
  await waitFor(() => errors.length === 1);
  assert.equal(reloads, 1);
  await fs.writeFile(input, 'fixed content');
  await waitFor(() => reloads === 2);
  assert.match(await (await fetch(url)).text(), /fixed content/);
  server.close();
  assert.equal(browser.active, false);
});

test('closes the watcher if BrowserSync fails to start', async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ftc-serve-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  let exits = 0;
  const browser = {
    active: false,
    init: (options, callback) => callback(new Error('server failed')),
    exit: () => { exits++; },
  };
  await assert.rejects(serveSite({
    data: {}, directories: [dir], outputDir: dir,
    render: async () => {}, log: { log() {}, error: assert.fail },
  }, browser), /server failed/);
  assert.ok(exits > 0);
});
