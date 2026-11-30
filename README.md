# Florida _FIRST_ Tech Challenge website

The Florida _FIRST_ Tech Challenge website is built with Node.js and Nunjucks,
then deployed to GitHub Pages. It provides public information about Florida
FTC program, leagues, events, teams, and news.

The build fetches current season, region, news, event, league, and team data
from `ftcregion.com`, then renders directory-based routes for the homepage,
leagues, events, and teams:

- `/`
- `/leagues/`
- `/events/`
- `/teams/`

Visitors can browse the complete schedule and team directory without JavaScript.
When JavaScript is available, the homepage selects the next Monday-Sunday event
week, and schedule and team views provide league and date filters.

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
linked to official documentation rather than duplicated where possible.

## Official resources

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
  season, news, event, league, and team data to the build.

The site content was checked against official resources on 2026-10-31.

FIRST registration and Florida event registration are separate. Florida
League Meets and tournaments require teams to be Event Ready, including two
registered adult coaches who complete applicable FIRST Youth Protection
Program screening steps. Registration prices are intentionally not hard-coded:
teams should confirm current fees through the linked official resources.

Florida documentation and the Region Manager API can reflect different points
in the changing league setup. The website renders the league list and counts
returned by the Region Manager API rather than freezing that changing list
into templates.

For local development and maintenance instructions, see
[CONTRIBUTING.md](CONTRIBUTING.md). Repository-specific guidance for coding
agents is in [AGENTS.md](AGENTS.md).
