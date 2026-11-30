# Agent guidance

## Repository purpose

This is a static Florida _FIRST_ Tech Challenge website. Node.js fetches JSON
from ftcregion.com, Nunjucks renders templates, and GitHub Actions deploys the
`docs/` artifact to GitHub Pages.

## Read first

- `scripts/build-site.js`: data fetching, canonical hashing, validation,
  sorting, template rendering, and generated file output.
- `scripts/watch-site.js`: local snapshot fetching, build, and BrowserSync
  behavior.
- `templates/`: Nunjucks page templates and macros.
- `static/`: CSS, JavaScript, and SVG assets copied into the generated site.
- `tests/`: Node test runner coverage.
- `.github/workflows/update-site.yml`: scheduled/manual/push deployment logic.

## Required working rules

- Use Node.js 22 or newer.
- Preserve static, build-time rendering and directory-based routes.
- Do not edit `docs/` as source: it is generated and ignored.
- Run `npm test` after source or behavior changes.
- Keep templates autoescaped and preserve the no-JavaScript fallbacks.
- Validate external API shapes and fail on incomplete or invalid data rather
  than publishing a partial site.
- Preserve data snapshot behavior and canonical SHA-256 hashing.
- Do not hard-code changing league membership or registration fees.
- Add tests for builder, rendering, filtering, watch, or data-shape behavior.

## Build and data behavior

The builder fetches six API payloads:

- `seasons`
- `region`
- `news`
- `events`
- `leagues`
- `teams`

The payload keys are combined under those names. The current season is the
latest valid numeric season year. The generated pages display the current
season's events, latest three news items, sorted leagues, sorted teams, and
current region statistics.

Canonical JSON sorts object keys for the SHA-256 hash while preserving array
order. Display sorting is separate:

- event lists are sorted by start date and news by send date;
- league cards and filter labels are sorted by name;
- teams are sorted by number;
- statewide events are listed first in the league schedule view.

Date logic assumes Florida time. Multi-day events remain upcoming through their
final day.

## Build commands

```sh
npm ci
npm test
npm run build
npm run watch
node scripts/build-site.js fetch /tmp/site-data.json
node scripts/build-site.js hash /tmp/site-data.json
node scripts/build-site.js build /tmp/site-data.json
```

`npm run build` and `node scripts/build-site.js build` fetch live data when no
snapshot is provided. Pass a snapshot path to build a previously fetched
dataset.

## Deployment behavior

GitHub Actions runs daily at 06:23 UTC and may be started manually or by
source pushes. It fetches data, tests the repository, and compares the fetched
data hash with `/data-hash.txt` on the published site:

- an unchanged hash skips scheduled or manual builds;
- changed data builds and deploys;
- an unset `PUBLISHED_SITE_URL`, failed hash read, or push to the tracked
  source files deploys the site;
- push runs always deploy even if API data is unchanged.

`DATA_API_TOKEN` is optional and should be set only if the APIs require bearer
authentication. `PUBLISHED_SITE_URL` must be the deployed site's base URL,
without assumptions about a specific repository or hosting path.

## Public content changes

Use the official Florida and FIRST resources for changing requirements.
Preserve distinct team/league/event information and linked official guidance.
When changing photos, confirm media release permission for students.
When a new season begins, check the RTX footer link in `templates/base.html`:
FIRST may change its season page or the generated anchor for the RTX
partnership section. Update the link and its rendering test if needed.
