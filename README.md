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
