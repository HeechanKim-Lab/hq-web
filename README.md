# HQ

**A calm planner on top of GitHub Projects.** Plan the day on a timeline, run your week as a sprint, and keep
every task as a GitHub issue in a private repository of your own. No database, no new account.

![HQ's Today view: tasks to plan on the left, the day's timeline on the right](docs/today-light.png)

- **Today.** Tasks that are overdue, due today, in progress or in this week's sprint, next to a 07:00–24:00
  timeline. Drag a task onto it, or type a time. Events from your own calendars show alongside.
- **Board.** Todo, In progress, In review and Done. Drag cards between columns. Work-in-progress limits show as
  `2/3` and turn red when you go over. Done keeps the last two weeks, folded after five.
- **Sprint.** One week at a time: estimates, a burn-up chart (planned, done, worked), last week's pace, and
  the backlog to pull from.
- **Time tracking.** ▶ on any task starts a timer (one at a time). Stopping it adds the time to the task's
  **Spent** field. Forgot? Type hours by hand.
- **Calendar and Roadmap.** A month view (Sunday or Monday first) and a ten-week Start-to-Due view.
- **Calendar feeds.** Subscribe from Apple Calendar, Google Calendar or Outlook: one feed per area, each in its
  own colour. Timed tasks become events with reminders.
- **Your calendars, read-only.** Link Apple (iCloud), Google or Outlook calendars to see their events on Today
  and in Calendar.
- **A task box.** Type `Call the bank tomorrow 3pm #life p1` and press Enter. Add a Gemini key and it also
  understands notes with several tasks in any language ("dentist friday morning, and finish the slides by monday").
- **Areas.** Every task belongs to one area (work, study, life, or your own), each with its own colour.
- **Light and dark, phone and desktop.** Install it to your Dock or home screen; it has its own icon.

| Board | Sprint |
|---|---|
| ![Board](docs/board-dark.png) | ![Sprint](docs/sprint-light.png) |

## How it works

HQ keeps nothing itself. When you sign in with GitHub, it reads and writes:

- **`<you>/hq`**, a private repository it creates for you: each task is an issue, labelled with its area.
- **A GitHub Project** named HQ with the fields Status, Area, Priority, Start, Due, Estimate, Spent and Sprint
  (weekly iterations).
- **`hq.config.json`** in that repository: your areas, time zone, linked calendars and limits.

So your tasks also work in GitHub's own board, table and roadmap views, on the GitHub mobile app, and with
anything else that speaks GitHub: Actions, the `gh` CLI, or an AI agent. The first time you sign in, HQ walks
you through a one-page setup that creates all of this.

## Get started

There are three ways to run HQ. They're the same code.

| | Demo | Your own server (e.g. Vercel) | Local app (Mac, Linux, Windows) |
|---|---|---|---|
| For | A look around | Using HQ from anywhere | Using HQ on one computer |
| Sign-in | None, sample data | GitHub | None: your own GitHub token |
| Setup | `HQ_DEMO=1` | A GitHub OAuth app + 4 settings | Node.js + `gh auth login` |

### Try the demo

```bash
git clone https://github.com/HeechanKim-Lab/hq-web && cd hq-web
npm install
HQ_DEMO=1 npm run dev
```

Open <http://localhost:3000>. Nothing is saved in demo mode.

### Deploy your own (Vercel, free tier)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FHeechanKim-Lab%2Fhq-web&env=ALLOWED_LOGIN,GITHUB_CLIENT_ID,GITHUB_CLIENT_SECRET,SESSION_SECRET&envDescription=See%20the%20README%3A%20GitHub%20OAuth%20app%20and%20who%20may%20sign%20in&project-name=hq)

1. **Create a GitHub OAuth app** at [github.com/settings/developers](https://github.com/settings/developers) →
   *New OAuth App*. Homepage URL: `https://<your-app>.vercel.app`. Callback URL:
   `https://<your-app>.vercel.app/api/auth/callback`. Then *Generate a new client secret*.
2. **Deploy** with the button above (or import the repository in Vercel) and fill in:

   | Variable | Value |
   |---|---|
   | `ALLOWED_LOGIN` | Your GitHub login. Several: `ada,bea`. Anyone: `*` |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From step 1 |
   | `SESSION_SECRET` | A long random string: `openssl rand -base64 32` |

3. **Open the app and sign in.** The setup page creates your repository, settings and project.
4. Optional: in your project on GitHub → *Workflows*, turn on **Item closed** and **Auto-close issue** so the
   board and issues stay in step when you work on GitHub directly.

Other hosts work too: it's a standard Next.js app (`npm run build && npm start`, Node 22).

### Run it on your computer

```bash
git clone https://github.com/HeechanKim-Lab/hq-web && cd hq-web
gh auth login --scopes project   # once; or put HQ_TOKEN=<a token with repo + project> in .env.local
npm install && npm run build
npm run local                    # http://localhost:3000, this computer only
```

On a Mac, `bash scripts/install-mac.sh` does the same and keeps HQ running in the background at every login
(log: `~/Library/Logs/hq-web.log`, remove with `scripts/uninstall-mac.sh`). Then in Safari:
**File → Add to Dock…** for an HQ app icon. Rerun the script after `git pull`.

## Settings

The gear icon opens **Settings**: time zone, the first day of the week in Calendar, the in-progress limit,
and links to your own calendars. They're saved in `hq.config.json` in your repository.

### Areas, statuses and limits: `hq.config.json`

Setup writes this file; edit it on GitHub for anything Settings doesn't cover, then press **Repair board** in
Settings to add whatever the project is missing (it never deletes anything).

```jsonc
{
  "project_number": 7,                    // set by setup
  "timezone": "Europe/Berlin",
  "week_start": 1,                        // calendar grid: 0 Sunday, 1 Monday
  "areas": {                              // up to 8; keys are lower-case
    "work":  { "option": "Work",  "color": "BLUE",   "emoji": "💼", "description": "Job, projects" },
    "study": { "option": "Study", "color": "PURPLE", "emoji": "📚", "description": "Classes, exams" }
  },
  "statuses": ["Todo", "In progress", "In review", "Done"],
  "status_roles": { "todo": "Todo", "doing": "In progress", "waiting": "In review", "done": "Done" },
  "default_priority": "P2",              // P0 urgent, P1 this week, P2 whenever
  "wip_limits": { "In progress": 3, "In review": { "work": 2, "study": 1 } },  // per column, or per area
  "sprint": { "field": "Sprint", "start": "2026-12-14", "length_days": 7, "count": 52 },
  "apple_calendars": ["webcal://p01-caldav.icloud.com/published/2/…"],
  "types": { "meeting": "Meetings and calls" },   // optional: extra labels the AI may use (type:meeting)
  "courses": {}, "projects": {}
}
```

Colours are GitHub's: `GREEN`, `BLUE`, `PURPLE`, `ORANGE`, `RED`, `PINK`, `YELLOW`, `GRAY`. When you rename an
area's `option`, rename the matching option of the project's Area field on GitHub too.

### Your calendars (read-only)

Paste links in Settings, one per line:

- **Apple Calendar:** right-click a calendar → *Share Calendar…* → *Public Calendar* → copy the link.
- **Google Calendar:** *Settings* → your calendar → *Secret address in iCal format*.
- **Outlook:** *Settings → Calendar → Shared calendars → Publish a calendar* → the ICS link.

The server fetches these links, so only those providers' hosts are accepted.

### Calendar feeds (subscribe to your tasks)

Feeds are served by the app itself, always up to date. They need two server settings, because calendar apps
fetch without signing in:

| Variable | Value |
|---|---|
| `CALENDAR_TOKEN` | A GitHub token that can read your board: a [classic token](https://github.com/settings/tokens) with `repo` and `read:project`. Local mode uses `HQ_TOKEN` when this is empty. |
| `CALENDAR_KEY` | A long random string (`openssl rand -hex 24`). It's part of every feed URL; change it to revoke them all. |

Settings then lists one link per area. Apple Calendar: *File → New Calendar Subscription*, auto-refresh every
hour. Google Calendar: *Other calendars → From URL*. Feeds belong to whoever owns `CALENDAR_TOKEN`; on a
shared server, other people's boards have none.

### AI (optional)

Without a key, the task box adds one task per message and understands shortcuts (`p0`–`p2`, `#area`) and simple
dates and times (`tomorrow`, `3pm`, `14:30`). With `GEMINI_API_KEY`
([get one](https://aistudio.google.com/apikey)) it turns free-form notes into several tasks, in any language,
and shows them for you to check before anything is added. `GEMINI_MODEL` picks the model.

### All server settings

| Variable | Needed for | |
|---|---|---|
| `ALLOWED_LOGIN` | Always | Who may sign in: a login, a comma-separated list, or `*` |
| `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET` | Hosted mode | GitHub sign-in |
| `HQ_TOKEN` | Local mode | Falls back to `gh auth token` |
| `HQ_REPO_NAME` | | Repository name for each user's board (default `hq`) |
| `HQ_REPO` | | One fixed repository (`owner/name`) for everyone, e.g. an organization's |
| `GEMINI_API_KEY`, `GEMINI_MODEL` | AI task box | |
| `CALENDAR_TOKEN`, `CALENDAR_KEY` | Calendar feeds | |
| `EXTRA_CALENDAR_ICS` | | More read-only calendars for every user of this server |
| `HQ_DEMO` | Demo | `1`: sample data, no sign-in, nothing saved |

`.env.example` has the same list with comments.

## Works with the `hq` command line

HQ started as a command-line tool (`hq.py`) that keeps the same board. This app reads the same
`hq.config.json`, writes the same labels, fields and issue-body metadata (`<!-- hq: {...} -->`), and files
sprints the same way, so you can use both on one board. If your config has `calendar.gist_id`, HQ also asks
your repository's `calendar.yml` workflow to republish the gist feeds after each change.

## Development

```bash
npm install
HQ_DEMO=1 npm run dev        # sample data, hot reload
npm test                     # unit tests (node --test)
npm run build && npm run e2e # end-to-end: Playwright against a fake GitHub (needs: pip install playwright)
```

The end-to-end suite (`e2e/`) runs the production build in local, hosted and demo mode against
`e2e/mock.mjs`, a fake GitHub (REST + GraphQL), Gemini and calendar server. It covers first-run setup for a
new account, an existing board, every view and action, settings, feeds, and the sign-in checks. Nothing
there touches the real GitHub. CI runs both suites on every push.

Code map: `lib/core.js` (pure logic: dates, drafts, board and sprint maths), `lib/config.js` (settings),
`lib/hq.js` (the board on GitHub), `lib/setup.js` (first run and repair), `lib/feeds.js` (calendar feeds),
`app/` (pages and server actions), `components/` (client UI).

## Security

See [SECURITY.md](SECURITY.md): what HQ stores (nothing server-side), which GitHub scopes it asks for and why,
and how to report a problem.

## License

[MIT](LICENSE)
