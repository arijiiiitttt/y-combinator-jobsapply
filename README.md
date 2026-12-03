<p align="center">
  <a>
    <img alt="ycom logo" src="docs/ycom.png" width="132">
  </a>
</p>
<p align="center"><b>Apply to startup jobs from your terminal.</b><br>
Track jobs, draft applications, log replies and apply overnight in a full screen terminal app.</p>

<p align="center"><img src="docs/screenshots/home.png" alt="yca home screen" width="860"></p>

## Quick start

```bash
npm link          # gives you the `yca` command (or run: node bin/yca.js)
yca               # opens the full-screen app; first run walks you through setup
```

Zero dependencies (Node 18+). Arrow keys move, **Enter** selects, **Esc** goes back.
Everything is also available as plain commands — run `yca help`.

## The app

### Pick a color scheme, with a live preview
Dark, light, solarized, colorblind-friendly or plain ANSI. Change it any time with `yca theme`.

<p align="center"><img src="docs/screenshots/theme.png" alt="color scheme picker" width="860"></p>

### Browse jobs ranked by fit
Set your preferences once (default: **engineering, remote only**, plus roles, experience range and
keywords). Every job gets a fit score, and jobs that break your rules are flagged with the reason.
Unread replies show a ●.

<p align="center"><img src="docs/screenshots/jobs.png" alt="job list with detail pane" width="860"></p>

### Act on a job
Draft an application, open the page, auto-fill it in a browser, set your company line, change status,
queue it for overnight, and log replies from the company (they count toward your reply rate).

<p align="center"><img src="docs/screenshots/jobmenu.png" alt="job actions menu" width="860"></p>

### Overnight apply
Queue jobs that fit, run a dry run to check the screenshots, then submit at a time you choose.

<p align="center"><img src="docs/screenshots/overnight.png" alt="overnight apply screen" width="860"></p>

## Commands

| Command | What it does |
|---|---|
| `yca` | Open the full-screen app |
| `yca init` / `yca prefs edit` | Profile and preferences |
| `yca add` / `yca list [--fit]` / `yca show <id>` | Track jobs, ranked by fit |
| `yca draft <id>` / `yca apply <id>` | Tailored draft; open page and mark applied |
| `yca why <id> "text"` | Company-specific line (needed for overnight) |
| `yca got <id> "text"` / `yca reply <id> "text"` / `yca inbox` / `yca msg <id>` | Message log and reply tracking |
| `yca queue add --fit` / `yca overnight [--submit] [--at 02:30]` | Overnight apply (dry run by default) |
| `yca overnight report` | Results and screenshots from the last run |
| `yca browser login` / `apply <id>` / `inbox` | Your YC account via a real browser |
| `yca theme [name]` / `yca export` / `yca stats` | Theme, CSV export, pipeline summary |

Data lives in `~/.yc-apply` (override with `YCA_HOME`).

## Browser mode and overnight apply

```bash
npm i playwright && npx playwright install chromium
yca browser login        # log in yourself once; no password is stored
```

- `yca browser apply <id>` pastes your draft into the page's message box. **You press Send.**
- `yca overnight` fills each queued form and screenshots it. Nothing is sent unless you pass `--submit`.
- Safeguards: only jobs that fit your preferences, have a company line and no `[placeholders]`; at most 15 per run;
  a random 1–3 minute pause between jobs.

> **Heads up:** the page selectors are best guesses and were tested on local pages, not on YC itself.
> "Submitted" means the Send button was clicked — check the screenshots and your account afterward.
> Automating a logged-in account may be against YC's terms; use at your own risk.

## Custom logo
Put your own ASCII art in `~/.yc-apply/logo.txt` and it replaces the header mark (colors are kept).