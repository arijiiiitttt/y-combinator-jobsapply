#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { load, save, findJob, draftsDir, STATUSES, DIR } from '../src/store.js';
import { draftApplication, matchSkills } from '../src/draft.js';
import { getPrefs, fit, CATEGORIES } from '../src/prefs.js';
import { ask, confirm, openUrl, table, bold, dim, green, red, orange, yellow, colorStatus } from '../src/ui.js';

const HELP = `${orange(bold('yca'))} — apply to Y Combinator startup jobs from your terminal

${bold('Usage')}  yca <command> [args]

  init                     Set up your profile (name, skills, links, pitch)
  add [url]                Add a job (interactive). Pass the workatastartup/YC URL to prefill
  prefs [edit]             Show / edit preferences (default: engineering, remote only)
  list [status] [--fit]    List jobs with a FIT score; --fit hides ones that break your prefs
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

const commands = {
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
if (!cmd || cmd === 'help' || cmd === '-h' || cmd === '--help') {
  console.log(HELP);
} else if (commands[cmd]) {
  await commands[cmd](...args);
} else {
  console.log(red(`Unknown command: ${cmd}`) + '\n\n' + HELP);
  process.exit(1);
}
