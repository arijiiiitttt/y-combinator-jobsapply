Run `yca` with no arguments for the full-screen app: arrow keys to move, Enter to select,
Esc to go back. Browse jobs with a live detail pane, add jobs, log replies, queue overnight
runs, and pick a color scheme (dark, light, solarized, colorblind-friendly, ansi) with a live
preview. Every action is also available as a plain command (`yca help`).

To use your own logo in the header, put ASCII art in `~/.yc-apply/logo.txt`.
See `docs/screenshots/`.

Zero dependencies (Node >= 18). Browser mode is optional.

    npm link            # gives you the `yca` command (or: node bin/yca.js ...)
    yca init            # profile
    yca prefs edit      # defaults: engineering + remote only
    yca add             # add a job (shows fit vs. your prefs)
    yca list --fit      # best matches first
    yca draft 1         # tailored draft
    yca apply 1         # open page, paste, mark applied
    yca got 1 "text"    # log a company reply; yca inbox / msg 1 / reply 1 "text"
    yca stats

## Browser mode (your YC account)
    npm i playwright && npx playwright install chromium
    yca browser login       # log in yourself once; session stays in ~/.yc-apply/browser-profile
    yca browser apply 1     # pastes the draft into the page's message box; YOU press Send
    yca browser inbox       # prints your YC messages page text

It never clicks submit and never stores your password. Page selectors are heuristic
(first visible textarea; messages URL override: YCA_MESSAGES_URL) and were only tested
on a local page, not on YC itself. Automating a logged-in account may be against
YC's terms; use at your own risk.

Data: ~/.yc-apply (override with YCA_HOME).

## Overnight apply
    yca why 1 "one specific sentence about the company"   # required per job
    yca queue add --fit            # or: yca queue add 1 2 3
    yca overnight                  # DRY RUN: fills each form, screenshots, sends nothing
    yca overnight --submit --at 02:30 --max 10    # wait until 02:30, then send
    yca overnight report           # results + screenshot paths

Safeguards: only jobs that fit your prefs, have a `why` line and no [placeholders];
capped at 15 per run (`--max`); random 1-3 min pause between jobs (`--delay s`);
`--show` shows the browser. Keep the terminal open and the computer awake.
"submitted" means the Send button was clicked; it cannot confirm YC accepted it,
so check the screenshots / your YC account in the morning. Run a dry run first.
