# Contributing

## Prerequisites

Use Node.js 22 or newer. The dev container provides Node.js LTS, npm, nvm,
Yarn, pnpm, and native-module build dependencies for Node-based website
development. Rebuild the container after changing its configuration.

Install dependencies and build locally:

```sh
npm ci
npm run build
```

For live development, run:

```sh
npm run watch
```

The watcher fetches API data once, builds the site, and serves it with
BrowserSync. Open the URL printed by the command. Changes under `templates/`
or `static/` trigger a rebuild and browser reload. Stop the watcher and server
with Ctrl+C.

Restart the command to fetch fresh data or to pick up changes to the generator.
To work offline with a previously fetched snapshot:

```sh
npm run watch -- /path/to/site-data.json
```

BrowserSync is a development dependency and is not included in the generated
site.

## Tests

Run the local build tests with:

```sh
npm test
```

Add or update tests alongside behavior changes. The test suite covers the
builder, watcher, event views, and team filtering.

## Building from a snapshot

Fetch data without publishing incomplete results:

```sh
node scripts/build-site.js fetch /tmp/site-data.json
```

Inspect or build that snapshot:

```sh
node scripts/build-site.js hash /tmp/site-data.json
node scripts/build-site.js build /tmp/site-data.json
```

Fetching fails on HTTP, JSON, or API errors. `docs/data-hash.txt` is the hash of
the JSON used for the generated site.

## Source and generated files

Edit source files in `templates/`, `static/`, and `scripts/`. Do not edit
`docs/` directly: it is a generated GitHub Pages artifact and is excluded from
Git.

Nunjucks renders templates at build time, and static assets are copied from
`static/` into `docs/assets/`. The favicon is also copied to `docs/favicon.ico`
so browsers can load it at the site root. The generated routes are `/`,
`/leagues/`, `/events/`, and `/teams/`.

## League map boundaries

The Leagues page's county colors use the
[2025 Florida league descriptions](https://ftc-events.firstinspires.org/2025/region/USFL)
as a baseline:

- Sarasota, Lee, Collier, and Charlotte belong to Southwest.
- Baker, Bradford, Columbia, Flagler, Putnam, and Union belong to Northeast
  Florida.
- Alachua remains in Northeast Florida.
- Volusia belongs to Space Coast.
- Marion is unaffiliated rather than assigned to ROBOT.
- Shared, unaffiliated, and otherwise unlisted counties are neutral.

To update boundaries, edit the county ID selectors and colors in
`static/florida-counties.svg` and the matching league card colors in
`static/site.css`. When adding a league color, add its code to `mapLeagueCodes`
in `scripts/build-site.js`. League cards link to the current season on
ftcregion.com; codes without a map color are labeled on the card.

## Content maintenance

Use official Florida FIRST and FIRST resources as the source of truth for
season-specific requirements. Do not hard-code changing registration fees or
league membership details because Florida documentation and the Region Manager
API can differ while league setup changes.

The hero currently uses an illustrated image placeholder. A future
replacement should be a wide, candid match photograph showing robots on the
field and student drive teams in the stands or drive-team area. Additional
useful images include students working in the pit and volunteers supporting an
event. Confirm media release permission before publishing photos of students.
