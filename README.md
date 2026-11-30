# Florida FIRST Tech Challenge website

The site is built with Node.js and Nunjucks, then deployed to GitHub Pages by
GitHub Actions. In the repository's Pages settings, select **GitHub Actions**
as the build and deployment source.

The build fetches the seasons, region, news, events, leagues, and teams APIs
from `ftcregion.com` and combines their JSON responses under the keys
`seasons`, `region`, `news`, `events`, `leagues`, and `teams`. Nunjucks renders the pages at
build time. If the APIs require bearer-token authentication, set the repository
secret `DATA_API_TOKEN`; otherwise it can be omitted.

Set the repository variable `PUBLISHED_SITE_URL` to the published site's base
URL (for example, `https://example.github.io/project`). The workflow reads
`.data-hash` from that URL and compares it with the fetched data's hash.
If the hashes match, scheduled and manual runs skip rendering and deployment.
If the URL is unset or the check fails, the workflow assumes this is the first deployment.
Pushes that change the site source always deploy, so template and code changes
are published even when the API data is unchanged.

The workflow runs daily at 06:23 UTC and can also be started manually. It fetches
JSON and hashes a compact representation with object keys sorted. When a build
is needed, it renders the templates using the same fetched snapshot and deploys
the generated `docs/` artifact without committing it to
the repository. The hash preserves the source array order; event and news lists
are sorted by their dates, league cards by name, and teams by number for display.

The generated site uses directory-based routes: `/`, `/leagues/`, `/events/`, and `/teams/`.
Nunjucks renders pages and copies shared CSS and
JavaScript from `static/` into `docs/assets/`. The build fetches and hashes
season, region, news, event, league, and team data; templates render the pages and
content at build time. Lightweight browser JavaScript selects the next
Monday–Sunday event week on the homepage. On the full schedule, visitors can
filter by league and view events by date (with completed events separated) or
by league (with statewide events first). Dates are evaluated in Florida time;
multi-day events remain upcoming through their final day. Without JavaScript,
the complete schedule remains available in date order.
The team directory can also be filtered by league, including teams without a
league assignment. Without JavaScript, the complete directory remains visible.
New API content appears after the next
build, while the date-based views advance as dates pass.

The Leagues page's county colors use the
[2025 Florida league descriptions](https://ftc-events.firstinspires.org/2025/region/USFL)
as a baseline, updated to move Sarasota, Lee, Collier, and Charlotte from Gulf
Coast to the current Southwest league and add Baker, Bradford, Columbia, Flagler,
Putnam, and Union to Northeast Florida. Alachua was already included in
Northeast Florida. Volusia, previously shared with Orlando Robotics, is assigned
to Space Coast, and Marion is unaffiliated rather than assigned to ROBOT.
Shared, unaffiliated, and otherwise unlisted counties are neutral. To update the boundaries, edit the
county ID selectors and colors in `static/florida-counties.svg` and the matching
league card colors in `static/site.css`. When adding a league color, add its
code to `mapLeagueCodes` in `scripts/build-site.js`. League cards link to the
current season on ftcregion.com; codes without a map color are labeled on the card.

## Audience pathways

- Families can learn what FTC is, find their local league, and contact the
  Florida Program Delivery Partner.
- Coaches get a registration and event-readiness checklist, with official
  Florida and FIRST guidance linked where requirements may change.
- Teams and families can browse the generated schedule and recent program news.
- Volunteers can explore event roles and current FIRST volunteer guidance.
- Sponsors can review Florida's team-, league-, and program-level support
  options and contact program leadership.

Florida FTC is administered by the Orlando Robotics Foundation. The site uses
the public program contact, AJ Foster (`afoster@firstpartners.org`), for
team-connection, volunteer, and sponsor inquiries. Season-specific details are
linked to the official documentation rather than duplicated where possible.

## Research sources and content notes

The site content was checked against official resources on 2026-10-31:

- [Florida FIRST](https://flfirst.org/) — public program, leagues, events, and
  team information.
- [Florida FTC program overview](https://docs.flfirst.org/overview/) and
  [team getting-started guide](https://docs.flfirst.org/teams/getting-started/)
  — local structure, team setup, and Florida terminology.
- [Florida event types](https://docs.flfirst.org/teams/event-types/) and
  [event checklist](https://docs.flfirst.org/teams/event-checklist/) — event
  progression and event readiness.
- [Florida sponsor guide](https://docs.flfirst.org/sponsors/home/) — team,
  league, and program sponsorship.
- [FIRST Tech Challenge](https://www.firstinspires.org/programs/ftc/) and
  [FIRST volunteer opportunities](https://www.firstinspires.org/ways-to-help/volunteer)
  — program-wide information and volunteer guidance.
- The [Florida Region Manager](https://ftcregion.com/) supplies current
  season/news/events data to the build.

FIRST registration and Florida event registration are separate. Florida
League Meets and tournaments require teams to be Event Ready, including two
registered adult coaches who complete the applicable FIRST Youth Protection
Program screening steps. Registration prices are intentionally not hard-coded:
the Florida documentation has displayed differing amounts, so teams should
confirm current fees through the linked official resources.

Florida documentation and the Region Manager API can reflect different points
in the changing league setup. The website renders the league list and counts
returned by the Region Manager API rather than freezing that changing list
into the templates.

The hero currently uses an illustrated image placeholder. Replace it with a
wide, candid match photograph showing robots on the field and student drive
teams in the stands or drive-team area. Additional useful images would be a
students-at-work pit photo and a volunteer supporting an event. Confirm media
release permission before publishing photos of students.

To build locally, use Node.js 22 or newer and install the dependencies:

```sh
npm ci
npm run build
```

The dev container also provides the Node.js LTS runtime, npm, nvm, Yarn, pnpm,
and native-module build dependencies for Node-based website development.
Rebuild the container after changing its configuration.

For live development, run the watcher:

```sh
npm run watch
```

It fetches the API data once, builds the site, and serves it with BrowserSync.
Open the URL printed in the terminal. Changes under `templates/` or `static/`
trigger a rebuild and browser reload. Stop the watcher and server with Ctrl+C.

Restart the command to fetch fresh data or to pick up changes to the generator
itself. To work offline with a previously fetched snapshot, use
`npm run watch -- /path/to/site-data.json`. BrowserSync is a development
dependency; it is not included in the generated site.

Run the local build tests with:

```sh
npm test
```

`docs/.data-hash` is the hash of the JSON used for the generated site.
The generated `docs/` folder should not be edited directly. For a build from a
specific snapshot, run `node scripts/build-site.js fetch /tmp/site-data.json`,
then `node scripts/build-site.js hash /tmp/site-data.json` or
`node scripts/build-site.js build /tmp/site-data.json`. Fetching fails on HTTP,
JSON, or API errors rather than publishing an incomplete site.
