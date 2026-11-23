#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const fsPromises = require('node:fs/promises');
const path = require('node:path');
const { fetchData, renderSite } = require('./build-site');

const ROOT = path.resolve(__dirname, '..');

async function watchSite({
  data, directories, outputDir, render = renderSite, debounceMs = 150,
  log = console, onBuild = () => {}, onClose = () => {},
}) {
  let timer;
  let building = false;
  let pending = false;
  let closed = false;
  const watchers = [];

  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    onClose();
  }

  async function rebuild() {
    if (closed) return;
    if (building) {
      pending = true;
      return;
    }
    building = true;
    try {
      await render(data, outputDir);
      log.log('Site built.');
      onBuild();
    } finally {
      building = false;
      if (pending && !closed) {
        pending = false;
        schedule();
      }
    }
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      rebuild().catch(error => log.error('Site rebuild failed:', error));
    }, debounceMs);
  }

  try {
    for (const directory of directories) {
      const watcher = fs.watch(directory, { recursive: true }, schedule);
      watcher.on('error', error => {
        log.error(`Cannot watch ${directory}:`, error);
        close();
        process.exitCode = 1;
      });
      watchers.push(watcher);
    }
    await rebuild();
  } catch (error) {
    close();
    throw error;
  }
  return { close };
}

async function serveSite(options, browser = require('browser-sync').create()) {
  let closed = false;
  const watcher = await watchSite({
    ...options,
    onBuild: () => {
      if (browser.active) browser.reload();
    },
    onClose: () => {
      closed = true;
      browser.exit();
    },
  });
  try {
    await new Promise((resolve, reject) => {
      browser.init({
        server: options.outputDir,
        open: false,
        ui: false,
        notify: false,
        online: false,
        ghostMode: false,
      }, error => error ? reject(error) : resolve());
    });
    if (closed) {
      browser.exit();
      throw new Error('Watcher stopped while BrowserSync was starting.');
    }
  } catch (error) {
    watcher.close();
    browser.exit();
    throw error;
  }
  return watcher;
}

async function main(args) {
  if (args.length > 1 || args[0]?.startsWith('-')) {
    throw new Error('Usage: npm run watch -- [snapshot.json]');
  }
  const data = args[0] ? JSON.parse(await fsPromises.readFile(args[0], 'utf8')) : await fetchData();
  const server = await serveSite({
    data,
    directories: [path.join(ROOT, 'templates'), path.join(ROOT, 'static')],
    outputDir: path.join(ROOT, 'docs'),
  });
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => server.close());
  }
  console.log('Watching templates and static assets. Press Ctrl+C to stop.');
}

if (require.main === module) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}

module.exports = { watchSite, serveSite };
