#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { load, save, findJob, draftsDir, STATUSES, DIR } from '../src/store.js';
import { draftApplication, matchSkills } from '../src/draft.js';
import { getPrefs, fit, CATEGORIES } from '../src/prefs.js';
import { runApp } from '../src/app.js';
import { THEMES, setTheme } from '../src/ui.js';
import { ask, confirm, openUrl, table, bold, dim, green, red, orange, yellow, colorStatus } from '../src/ui.js';

const HELP = `${bold('Y')}  ${orange(bold('yca'))} — apply to Y Combinator startup jobs from your terminal

${bold('Usage')}  yca <command> [args]

  init                     Set up your profile (name, skills, links, pitch)
  add [url]                Add a job (interactive). Pass the workatastartup/YC URL to prefill
  prefs [edit]             Show / edit preferences (default: engineering, remote only)
  list [status] [--fit]    List jobs with a FIT score; --fit hides ones that break your prefs
  (no command)             Open the full-screen interactive app
  theme [name]             Set color theme: ${Object.keys(THEMES).join(' | ')}
  export [file]            Export all jobs to CSV
  why <id> <text...>       Set the company-specific line (required for overnight apply)
  queue [add <ids>|add --fit|clear]   Jobs queued for overnight apply
  overnight [--submit] [--at HH:MM] [--max N] [--show]   Apply to the queue unattended (dry-run unless --submit)
  overnight report         Show what the last overnight run did
  browser login            Log in to your YC account once (real browser window, session kept locally)
  browser apply <id>       Open the job, paste your draft into the message box, you press Send
  browser inbox            Read your YC messages page in the terminal
  inbox                    Jobs with unread replies
  msg <id>                 Show the message thread for a job
  got <id> [text...]       Log a reply FROM the company (counts toward reply rate)
  reply <id> [text...]     Log a message YOU sent (opens the job's thread page if --open)
  show <id>                Job details + skill match against your profile
  draft <id>               Generate a tailored application draft (saved to a file)
  apply <id>               Copy-ready draft, open the apply page, mark as applied
  status <id> <status>     Set status: ${STATUSES.join(' | ')}
  note <id> <text...>      Attach a note to a job
  rm <id>                  Remove a job
  stats                    Pipeline summary

Data lives in ${dim(DIR)} (override with YCA_HOME).
`;

const needProfile = (data) => {
  if (!data.profile) {
    console.log(red('No profile yet.') + ' Run ' + bold('yca init') + ' first.');
    process.exit(1);
  }
};
const needJob = (data, id) => {
  const job = findJob(data, id);
  if (!job) {
    console.log(red(`No job with id ${id}.`) + ' See ' + bold('yca list'));
    process.exit(1);
  }
  return job;
};
const csv = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);

const unread = (j) => (j.thread || []).length > 0 && j.thread[j.thread.length - 1].from === 'them' && !j.thread[j.thread.length - 1].read;
const printThread = (j) => {
  console.log(`${bold(j.title)} @ ${orange(j.company)}  ${dim('#' + j.id)}\n`);
  if (!(j.thread || []).length) return console.log(dim('No messages yet.'));
  for (const m of j.thread) {
    const who = m.from === 'me' ? green('you ') : orange('them');
    console.log(`${dim(m.at.slice(0, 16).replace('T', ' '))}  ${who}  ${m.text}`);
  }
};
const logMsg = async (id, from, text) => {
  const data = load();
  const j = needJob(data, id);
  j.thread ||= [];
  const t = text.length ? text.join(' ') : await ask(from === 'me' ? 'Your message' : 'Their message');
  if (!t) return console.log(red('Empty message, nothing logged.'));
  if (from === 'me') j.thread.forEach((m) => (m.read = true));
  j.thread.push({ from, text: t, at: new Date().toISOString(), read: from === 'me' });
  if (from === 'them' && ['saved', 'drafted', 'applied', 'ghosted'].includes(j.status)) j.status = 'interview';
  save(data);
  console.log(green(from === 'me' ? 'Reply logged.' : 'Reply logged. Status → interview (change with `yca status`).'));
  return j;
};

const logFile = () => path.join(DIR, 'overnight.log.json');
const readLog = () => { try { return JSON.parse(fs.readFileSync(logFile(), 'utf8')); } catch { return []; } };
const PLACEHOLDER = /\[[^\]]+\]/;

const commands = {
  theme(name) {
    const data = load();
    if (!name) return console.log(`Current: ${bold(data.theme || 'dark')}\nAvailable: ${Object.keys(THEMES).join(', ')}`);
    if (!THEMES[name]) return console.log(red('Unknown theme. ') + Object.keys(THEMES).join(', '));
    data.theme = name; save(data); setTheme(name);
    console.log(green(`Theme set to ${name}.`));
  },

  export(file = 'yca-jobs.csv') {
    const { jobs } = load();
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['id', 'company', 'title', 'location', 'status', 'applied_at', 'url', 'replies'].join(',')];
    for (const j of jobs) rows.push([j.id, j.company, j.title, j.location, j.status, j.appliedAt || '', j.url, (j.thread || []).filter((m) => m.from === 'them').length].map(q).join(','));
    fs.writeFileSync(file, rows.join('\n') + '\n');
    console.log(green(`Exported ${jobs.length} jobs to ${file}`));
  },

  why(id, ...text) {
    const data = load();
    const j = needJob(data, id);
    if (!text.length) return console.log(red('Usage: yca why <id> <one specific sentence about the company>'));
    j.why = text.join(' ');
    save(data);
    console.log(green(`Saved for #${j.id}.`));
  },

  queue(sub, ...ids) {
    const data = load();
    const prefs = getPrefs(data);
    if (sub === 'clear') { data.jobs.forEach((j) => (j.queued = false)); save(data); return console.log(green('Queue cleared.')); }
    if (sub === 'add') {
      const pick = ids.includes('--fit')
        ? data.jobs.filter((j) => ['saved', 'drafted'].includes(j.status) && fit(j, prefs).ok)
        : ids.map((i) => needJob(data, i));
      for (const j of pick) {
        const f = fit(j, prefs);
        if (!f.ok) { console.log(yellow(`Skipped #${j.id}: ${f.reasons.join(', ')}`)); continue; }
        j.queued = true;
      }
      save(data);
    }
    const q = data.jobs.filter((j) => j.queued && j.status !== 'applied');
    if (!q.length) return console.log(dim('Queue is empty. Add with: yca queue add <ids> | --fit'));
    table(q, [
      { label: 'ID', get: (j) => j.id },
      { label: 'COMPANY', get: (j) => j.company },
      { label: 'ROLE', get: (j) => j.title },
      { label: 'READY', get: (j) => (j.why ? green('yes') : red('needs: yca why ' + j.id + ' "..."')) },
    ]);
  },

  async overnight(...args) {
    if (args[0] === 'report') {
      const log = readLog();
      if (!log.length) return console.log(dim('No overnight runs yet.'));
      const last = log[log.length - 1];
      console.log(bold(`Run ${last.at.slice(0, 16).replace('T', ' ')} UTC`) + dim(last.submit ? '  (submitting)' : '  (dry run)'));
      for (const r of last.results) console.log(`  #${r.id} ${r.company.padEnd(20)} ${r.state}${r.error ? dim('  ' + r.error) : ''}${r.shot ? dim('\n      ' + r.shot) : ''}`);
      for (const s of last.skipped) console.log(yellow(`  skipped #${s.id} ${s.company}: ${s.reason}`));
      return;
    }
    const submit = args.includes('--submit');
    const show = args.includes('--show');
    const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
    const max = Number(opt('--max', 15));
    const at = opt('--at', '');
    const data = load();
    needProfile(data);
    const prefs = getPrefs(data);

    const picked = [], skipped = [];
    for (const j of data.jobs.filter((x) => x.queued && x.status !== 'applied')) {
      const f = fit(j, prefs);
      const { body } = draftApplication(data.profile, j);
      const reason = !j.url ? 'no apply URL' : !f.ok ? f.reasons.join(', ') : !j.why ? 'no company line (yca why)' : PLACEHOLDER.test(body) ? 'draft has [placeholders] (fix profile.pitch)' : '';
      if (reason) skipped.push({ id: j.id, company: j.company, reason });
      else picked.push({ job: j, body });
    }
    const batch = picked.slice(0, max);
    skipped.forEach((s) => console.log(yellow(`Skipping #${s.id} ${s.company}: ${s.reason}`)));
    if (!batch.length) return console.log(red('Nothing ready to apply to.') + ' See ' + bold('yca queue'));
    console.log(`${batch.length} job(s) ready${picked.length > max ? ` (capped at ${max})` : ''}. Mode: ${submit ? red('SUBMIT') : green('dry run (fill only, nothing sent)')}`);
    if (process.stdin.isTTY && !at && !(await confirm('Start now?'))) return;

    if (at) {
      const m = at.match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return console.log(red('--at must look like 02:30'));
      const t = new Date(); t.setHours(+m[1], +m[2], 0, 0);
      if (t <= new Date()) t.setDate(t.getDate() + 1);
      console.log(`Waiting until ${t.toString().slice(0, 21)} — keep this terminal open and the computer awake.`);
      await new Promise((r) => setTimeout(r, t - new Date()));
    }
    const b = await import('../src/browser.js').catch((e) => { console.log(red(e.message)); process.exit(1); });
    const shotDir = path.join(DIR, 'overnight', new Date().toISOString().slice(0, 10));
    fs.mkdirSync(shotDir, { recursive: true });
    const results = await b.runBatch(batch, {
      submit, headless: !show, shotDir,
      delayMs: opt('--delay') ? [Number(opt('--delay')) * 1000, Number(opt('--delay')) * 1000] : undefined,
      onResult: (r) => console.log(`#${r.id} → ${r.state}${r.error ? dim('  ' + r.error) : ''}`),
    }).catch((e) => { console.log(red(e.message)); return []; });

    const d2 = load();
    for (const r of results) {
      const j = findJob(d2, r.id);
      if (r.state === 'submitted') { j.status = 'applied'; j.appliedAt = new Date().toISOString(); j.queued = false; }
      r.company = j.company;
    }
    save(d2);
    const log = readLog();
    log.push({ at: new Date().toISOString(), submit, results, skipped });
    fs.writeFileSync(logFile(), JSON.stringify(log.slice(-30), null, 2));
    const n = results.filter((r) => r.state === 'submitted').length;
    console.log(green(`\nDone. ${n} submitted, ${results.length - n} not.`) + ' Review with ' + bold('yca overnight report'));
  },

  async prefs(sub) {
    const data = load();
    const p = getPrefs(data);
    if (sub === 'edit') {
      console.log(bold('Preferences') + dim(' (Enter keeps current value; comma-separate lists)\n'));
      const np = {
        categories: csv(await ask(`Job categories (${CATEGORIES.join('/')})`, p.categories.join(', '))),
        remote: await ask('Remote: only / any / hybrid-ok', p.remote),
        locations: csv(await ask('Accepted locations if not remote-only', p.locations.join(', '))),
        roles: csv(await ask('Role keywords you want (backend, founding, ml...)', p.roles.join(', '))),
        avoid: csv(await ask('Keywords to avoid (intern, manager...)', p.avoid.join(', '))),
        yearsExperience: Number(await ask('Your years of experience', p.yearsExperience ?? '')) || null,
        minYears: Number(await ask('Min years the job should ask for', p.minYears)) || 0,
        maxYears: (await ask('Max years the job may ask for (blank = no cap)', p.maxYears ?? '')) || null,
        keywords: csv(await ask('Bonus keywords (stack, domains)', p.keywords.join(', '))),
      };
      if (np.maxYears != null) np.maxYears = Number(np.maxYears);
      if (!['only', 'any', 'hybrid-ok'].includes(np.remote)) np.remote = 'only';
      data.prefs = np;
      save(data);
      return console.log(green('Preferences saved.'));
    }
    console.log(bold('Preferences') + (data.prefs ? '' : dim('  (defaults: engineering, remote only)')));
    for (const [k, v] of Object.entries(p)) console.log(`  ${k.padEnd(16)} ${Array.isArray(v) ? v.join(', ') || dim('—') : v ?? dim('—')}`);
    console.log(dim('\nChange with: yca prefs edit'));
  },

  async browser(sub, id) {
    const b = await import('../src/browser.js').catch((e) => { console.log(red(e.message)); process.exit(1); });
    try {
      if (sub === 'login') return await b.login();
      if (sub === 'inbox') {
        const t = await b.readInbox();
        console.log(t.slice(0, 4000) + (t.length > 4000 ? dim('\n…(truncated)') : ''));
        return console.log(dim('\nLog a reply with: yca got <id> "text"'));
      }
      if (sub === 'apply') {
        const data = load();
        needProfile(data);
        const j = needJob(data, id);
        const f = fit(j, getPrefs(data));
        if (!f.ok && !(await confirm(`#${j.id} is outside your preferences (${f.reasons.join(', ')}). Apply anyway?`, false))) return;
        const { subject, body } = draftApplication(data.profile, j);
        if (/\[[^\]]+\]/.test(body)) console.log(yellow('Note: draft still has [bracketed] placeholders — edit them in the browser.'));
        if (await b.fillApplication(j.url, body)) {
          j.status = 'applied';
          j.appliedAt = new Date().toISOString();
          save(data);
          console.log(green('Marked as applied.'));
        }
        return;
      }
      console.log('Usage: yca browser login | apply <id> | inbox');
    } catch (e) {
      console.log(red(e.message));
      process.exit(1);
    }
  },

  inbox() {
    const { jobs } = load();
    const u = jobs.filter(unread);
    if (!u.length) return console.log(dim('No unread replies.'));
    for (const j of u) {
      const last = j.thread[j.thread.length - 1];
      console.log(`${orange('●')} #${j.id} ${bold(j.company)} — ${j.title}\n    ${last.text.slice(0, 100)}`);
    }
  },

  msg(id) {
    const data = load();
    const j = needJob(data, id);
    printThread(j);
    (j.thread || []).forEach((m) => (m.read = true));
    save(data);
  },

  async got(id, ...text) { await logMsg(id, 'them', text); },
  async reply(id, ...text) {
    const open = text.includes('--open');
    text = text.filter((x) => x !== '--open');
    const j = await logMsg(id, 'me', text);
    if (j && open && j.url) openUrl(j.url);
  },

  async init() {
    const data = load();
    const p = data.profile || {};
    console.log(bold('Profile setup') + dim(' (press Enter to keep current value)\n'));
    data.profile = {
      name: await ask('Full name', p.name),
      email: await ask('Email', p.email),
      phone: await ask('Phone (optional)', p.phone),
      headline: await ask('One-line headline (e.g. "full-stack engineer, 4 yrs")', p.headline),
      skills: csv(await ask('Skills, comma separated', (p.skills || []).join(', '))),
      links: csv(await ask('Links (GitHub, site, LinkedIn), comma separated', (p.links || []).join(', '))),
      pitch: await ask('Pitch: 1-2 sentences about your best project', p.pitch),
    };
    save(data);
    console.log(green('Profile saved.'));
  },

  async add(url) {
    const data = load();
    const job = {
      id: data.nextId++,
      url: url || '',
      company: '', title: '', location: '', description: '', tags: [],
      status: 'saved', notes: [], addedAt: new Date().toISOString(), appliedAt: null,
    };
    if (url) {
      const m = url.match(/companies\/([^/?#]+)/);
      if (m) job.company = m[1].replace(/-/g, ' ');
    }
    job.company = await ask('Company', job.company);
    job.title = await ask('Role title');
    job.location = await ask('Location', 'Remote');
    job.url = await ask('Apply URL', job.url);
    job.category = await ask(`Category (${CATEGORIES.join('/')})`, 'engineering');
    const yrs = await ask('Years of experience required (blank = unknown)');
    job.minExp = yrs === '' ? null : Number(yrs);
    job.remote = /remote/i.test(job.location);
    job.tags = csv(await ask('Tags (stack, keywords), comma separated'));
    job.description = await ask('Paste job description (one line, optional)');
    if (!job.company || !job.title) {
      console.log(red('Company and title are required.'));
      process.exit(1);
    }
    job.thread = [];
    data.jobs.push(job);
    save(data);
    console.log(green(`Added #${job.id}: ${job.title} @ ${job.company}`));
    const f = fit(job, getPrefs(data));
    console.log(f.ok ? green(`Fits your preferences (${f.score}/100)`) : red(`Outside your preferences: ${f.reasons.join(', ')}`));
  },

  list(...args) {
    const data = load();
    const onlyFit = args.includes('--fit');
    const status = args.find((x) => !x.startsWith('--'));
    const prefs = getPrefs(data);
    let jobs = data.jobs.map((j) => ({ ...j, _fit: fit(j, prefs) }));
    if (status) jobs = jobs.filter((j) => j.status === status);
    if (onlyFit) jobs = jobs.filter((j) => j._fit.ok);
    jobs.sort((x, y) => y._fit.ok - x._fit.ok || y._fit.score - x._fit.score);
    if (!jobs.length) return console.log(dim('No jobs. Add one with `yca add`.'));
    table(jobs, [
      { label: 'ID', get: (j) => j.id },
      { label: 'COMPANY', get: (j) => j.company },
      { label: 'ROLE', get: (j) => j.title },
      { label: 'LOCATION', get: (j) => j.location },
      { label: 'FIT', get: (j) => (j._fit.ok ? green(j._fit.score) : red('✗ ' + j._fit.reasons[0])) },
      { label: 'STATUS', get: (j) => colorStatus(j.status) + (unread(j) ? orange(' ●') : '') },
    ]);
  },

  show(id) {
    const data = load();
    const j = needJob(data, id);
    console.log(`${bold(j.title)} @ ${orange(j.company)}  ${dim('#' + j.id)}`);
    console.log(`${j.location}  ·  ${colorStatus(j.status)}${j.appliedAt ? dim('  applied ' + j.appliedAt.slice(0, 10)) : ''}`);
    if (j.url) console.log(dim(j.url));
    if (j.tags.length) console.log('Tags: ' + j.tags.join(', '));
    if (j.description) console.log('\n' + j.description);
    if (data.profile) {
      const { hits, misses } = matchSkills(data.profile, j);
      console.log(`\nSkill match: ${green(hits.join(', ') || 'none')}${misses.length ? dim('  (not mentioned: ' + misses.join(', ') + ')') : ''}`);
    }
    if (j.notes.length) console.log('\nNotes:\n' + j.notes.map((n) => `  - ${n}`).join('\n'));
  },

  draft(id) {
    const data = load();
    needProfile(data);
    const j = needJob(data, id);
    const { subject, body } = draftApplication(data.profile, j);
    const file = path.join(draftsDir(), `${j.id}-${j.company.replace(/\W+/g, '_')}.txt`);
    fs.writeFileSync(file, `Subject: ${subject}\n\n${body}`);
    if (j.status === 'saved') j.status = 'drafted';
    save(data);
    console.log(dim('─'.repeat(60)));
    console.log(bold(subject) + '\n\n' + body);
    console.log(dim('─'.repeat(60)));
    console.log(green('Saved: ') + file);
    console.log(dim('Edit the [bracketed] parts before sending.'));
  },

  async apply(id) {
    const data = load();
    needProfile(data);
    const j = needJob(data, id);
    const file = path.join(draftsDir(), `${j.id}-${j.company.replace(/\W+/g, '_')}.txt`);
    if (!fs.existsSync(file)) {
      const { subject, body } = draftApplication(data.profile, j);
      fs.writeFileSync(file, `Subject: ${subject}\n\n${body}`);
    }
    const text = fs.readFileSync(file, 'utf8');
    if (/\[[^\]]+\]/.test(text)) {
      console.log(red('Your draft still has [bracketed] placeholders.') + ` Edit: ${file}`);
      if (!(await confirm('Continue anyway?', false))) return;
    }
    console.log('\n' + text);
    if (!j.url) return console.log(red('No apply URL on this job.'));
    if (await confirm(`Open ${j.url} in your browser?`)) openUrl(j.url);
    console.log(dim('Paste the draft into the form and submit it yourself.'));
    if (await confirm('Did you submit?', false)) {
      j.status = 'applied';
      j.appliedAt = new Date().toISOString();
      save(data);
      console.log(green('Marked as applied.'));
    }
  },

  status(id, status) {
    const data = load();
    const j = needJob(data, id);
    if (!STATUSES.includes(status)) {
      console.log(red('Status must be one of: ') + STATUSES.join(', '));
      process.exit(1);
    }
    j.status = status;
    if (status === 'applied' && !j.appliedAt) j.appliedAt = new Date().toISOString();
    save(data);
    console.log(`#${j.id} → ${colorStatus(status)}`);
  },

  note(id, ...text) {
    const data = load();
    const j = needJob(data, id);
    if (!text.length) return console.log(red('Usage: yca note <id> <text...>'));
    j.notes.push(text.join(' '));
    save(data);
    console.log(green('Note added.'));
  },

  async rm(id) {
    const data = load();
    const j = needJob(data, id);
    if (!(await confirm(`Remove #${j.id} ${j.title} @ ${j.company}?`, false))) return;
    data.jobs = data.jobs.filter((x) => x.id !== j.id);
    save(data);
    console.log(green('Removed.'));
  },

  stats() {
    const { jobs } = load();
    if (!jobs.length) return console.log(dim('Nothing tracked yet.'));
    for (const s of STATUSES) {
      const n = jobs.filter((j) => j.status === s).length;
      console.log(`${colorStatus(s.padEnd(10))} ${'█'.repeat(n)} ${n}`);
    }
    const applied = jobs.filter((j) => ['applied', 'interview', 'offer', 'rejected', 'ghosted'].includes(j.status)).length;
    const replies = jobs.filter((j) => ['interview', 'offer', 'rejected'].includes(j.status) || (j.thread || []).some((m) => m.from === 'them')).length;
    console.log(dim(`\n${jobs.length} tracked · ${applied} applied · ${applied ? Math.round((replies / applied) * 100) : 0}% replied`));
  },
};

const [cmd, ...args] = process.argv.slice(2);
setTheme(load().theme);
if (!cmd && process.stdin.isTTY && process.stdout.isTTY) {
  await runApp(commands);
} else if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') {
  console.log(HELP);
} else if (commands[cmd]) {
  await commands[cmd](...args);
} else {
  console.log(red(`Unknown command: ${cmd}`) + '\n\n' + HELP);
  process.exit(1);
}
