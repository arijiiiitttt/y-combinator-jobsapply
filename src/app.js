// Interactive full-screen app: run `yca` with no arguments.
import { load, save, findJob, STATUSES } from './store.js';
import { getPrefs, fit, CATEGORIES } from './prefs.js';
import * as T from './tui.js';
import {
  THEMES, setTheme, bold, dim, green, red, yellow, orange, colorStatus, ask, openUrl,
} from './ui.js';

class ExitSignal extends Error {}
let commands = {};

const unread = (j) => {
  const last = (j.thread || [])[(j.thread || []).length - 1];
  return !!last && last.from === 'them' && !last.read;
};
const edit = (id, fn) => { const d = load(); const j = findJob(d, id); if (j) fn(j, d); save(d); };
const trunc = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// Run a classic (line-based) command: leave the full-screen UI, run it, come back.
async function runCmd(name, ...args) {
  T.suspend();
  const realExit = process.exit;
  process.exit = () => { throw new ExitSignal(); };
  try { await commands[name](...args); }
  catch (e) { if (!(e instanceof ExitSignal)) console.log(red(e.message)); }
  finally { process.exit = realExit; }
  await ask(dim('\nPress Enter to return'));
  T.resume();
}

// ---- Previews -----------------------------------------------------------
function pipeline(jobs, w) {
  const max = Math.max(1, ...STATUSES.map((s) => jobs.filter((j) => j.status === s).length));
  return STATUSES.map((s) => {
    const n = jobs.filter((j) => j.status === s).length;
    return `${colorStatus(s.padEnd(10))} ${orange('█'.repeat(Math.round((n / max) * Math.max(4, w - 20))))} ${n}`;
  });
}

function jobPreview(j, data, w) {
  const f = fit(j, getPrefs(data));
  const lines = [
    bold(j.title),
    `${dim(j.location || '—')}  ·  ${colorStatus(j.status)}${j.queued ? yellow('  · queued') : ''}`,
    f.ok ? green(`fit ${f.score}/100`) : red(`✗ ${f.reasons.join(', ')}`),
  ];
  if (j.tags?.length) lines.push(dim('tags: ') + j.tags.join(', '));
  if (j.why) lines.push('', dim('why: ') + j.why);
  if (j.description) lines.push('', ...T.wrap(j.description, w).slice(0, 5));
  const th = (j.thread || []).slice(-3);
  if (th.length) {
    lines.push('', dim('— messages —'));
    for (const m of th) lines.push(`${m.from === 'me' ? green('you ') : orange('them')} ${trunc(m.text, w - 6)}`);
  }
  return { title: `#${j.id} ${j.company}`, lines };
}

function samplePreview() {
  return {
    title: 'Preview',
    lines: [
      dim('# your pipeline, at a glance'), '',
      `${orange('#1')} Acme AI — Founding Engineer`,
      `   ${green('fit 92')}  ${colorStatus('applied')}  ${dim('remote')}`,
      `${orange('#2')} Beta Labs — Backend Engineer`,
      `   ${green('fit 81')}  ${colorStatus('drafted')}  ${dim('remote')}`,
      `${orange('#3')} Gamma — Brand Designer`,
      `   ${red('✗ category design')}  ${colorStatus('saved')}`, '',
      green('+ python, react matched'),
      red('- postgres not mentioned'),
      yellow('! draft has [placeholders]'),
    ],
  };
}

// ---- Screens ------------------------------------------------------------
async function themeScreen() {
  const data = load();
  const original = data.theme || 'dark';
  const names = Object.keys(THEMES);
  const r = await T.select({
    header: T.banner,
    title: 'Choose your color scheme',
    index: Math.max(0, names.indexOf(original)),
    items: names.map((n) => ({ label: THEMES[n].label, value: n })),
    preview: (item) => { setTheme(item.value); return samplePreview(); },
  });
  const chosen = r ? r.value : original;
  setTheme(chosen);
  data.theme = chosen;
  save(data);
}

async function onboarding() {
  const r = await T.select({
    header: T.banner,
    title: 'Welcome',
    subtitle: 'Track jobs, draft applications and apply — without leaving the terminal.',
    items: [{ label: 'Get started', value: 'go' }, { label: 'Quit', value: 'quit' }],
    footer: 'Enter to continue',
  });
  if (!r || r.value === 'quit') { T.cleanup(); process.exit(0); }
  await themeScreen();
  await runCmd('init');
  await runCmd('prefs', 'edit');
}

async function addJobFlow() {
  const step = (label, initial = '', hint = '') => T.input({ title: 'Add a job', label, initial, hint });
  const company = await step('Company'); if (!company) return;
  const title = await step('Role title'); if (!title) return;
  const location = await step('Location', 'Remote');
  if (location === null) return;
  const url = await step('Apply URL', '', 'The workatastartup.com job link');
  if (url === null) return;
  const cat = await T.select({
    header: T.miniHeader('Add a job'), title: 'Category',
    items: CATEGORIES.map((c) => ({ label: c, value: c })),
  });
  if (!cat) return;
  const yrs = await step('Years of experience required', '', 'Leave blank if unknown'); if (yrs === null) return;
  const tags = await step('Tags (comma separated)', '', 'Stack and keywords, e.g. python, react'); if (tags === null) return;
  const description = await step('Short description / paste of the posting'); if (description === null) return;

  const d = load();
  const job = {
    id: d.nextId++, company, title, location: location || 'Remote', url,
    category: cat.value, minExp: yrs === '' || isNaN(+yrs) ? null : +yrs,
    remote: /remote/i.test(location || 'Remote'),
    tags: tags.split(',').map((x) => x.trim()).filter(Boolean),
    description, status: 'saved', notes: [], thread: [],
    addedAt: new Date().toISOString(), appliedAt: null,
  };
  d.jobs.push(job);
  save(d);
  const f = fit(job, getPrefs(d));
  await T.notice(`Added #${job.id}`, [
    bold(`${job.title} @ ${job.company}`), '',
    f.ok ? green(`Fits your preferences (${f.score}/100)`) : red(`Outside your preferences: ${f.reasons.join(', ')}`),
  ], { color: f.ok ? green : red });
}

async function logMessage(j, from) {
  const text = await T.input({
    title: from === 'them' ? `Reply from ${j.company}` : `Your message to ${j.company}`,
    label: 'Message', hint: from === 'them' ? 'Paste what they wrote — it counts toward your reply rate' : '',
  });
  if (!text) return;
  edit(j.id, (x) => {
    x.thread ||= [];
    if (from === 'me') x.thread.forEach((m) => (m.read = true));
    x.thread.push({ from, text, at: new Date().toISOString(), read: from === 'me' });
    if (from === 'them' && ['saved', 'drafted', 'applied', 'ghosted'].includes(x.status)) x.status = 'interview';
  });
}

async function viewThread(j) {
  edit(j.id, (x) => (x.thread || []).forEach((m) => (m.read = true)));
  const d = load();
  const cur = findJob(d, j.id);
  const lines = (cur.thread || []).length
    ? cur.thread.flatMap((m) => {
        const who = m.from === 'me' ? green('you ') : orange('them');
        const [first, ...rest] = T.wrap(m.text, T.width() - 24);
        return [`${dim(m.at.slice(0, 16).replace('T', ' '))}  ${who}  ${first}`, ...rest.map((r) => ' '.repeat(26) + r)];
      })
    : [dim('No messages yet.')];
  await T.notice(`${cur.company} — messages`, lines);
}

async function jobMenu(id) {
  let idx = 0;
  while (true) {
    const data = load();
    const j = findJob(data, id);
    if (!j) return;
    const r = await T.select({
      header: () => T.miniHeader(`${j.company} › ${j.title}`),
      title: 'What would you like to do?',
      index: idx,
      items: [
        { label: 'Write application draft', value: 'draft' },
        { label: 'Apply — open page & paste manually', value: 'apply' },
        { label: 'Apply — browser auto-fill', value: 'bapply', hint: 'needs yca browser login' },
        { label: 'Open job page', value: 'open' },
        { label: 'Set company line (“why us”)', value: 'why', hint: j.why ? 'set' : 'needed for overnight' },
        { label: 'Change status', value: 'status', hint: j.status },
        { label: j.queued ? 'Remove from overnight queue' : 'Add to overnight queue', value: 'queue' },
        { label: 'Log reply from company', value: 'got' },
        { label: 'Log my message', value: 'me' },
        { label: 'View messages', value: 'thread', hint: unread(j) ? 'unread ●' : '' },
        { label: 'Add note', value: 'note' },
        { label: 'Remove job', value: 'rm' },
      ],
      preview: (_, w) => jobPreview(j, data, w),
    });
    if (!r) return;
    idx = r.index;
    switch (r.value) {
      case 'draft': await runCmd('draft', id); break;
      case 'apply': await runCmd('apply', id); break;
      case 'bapply': await runCmd('browser', 'apply', id); break;
      case 'open': if (j.url) openUrl(j.url); break;
      case 'why': {
        const t = await T.input({ title: `Why ${j.company}?`, label: 'One line', initial: j.why || '', hint: 'One specific sentence about their product or a recent launch' });
        if (t !== null) edit(id, (x) => { x.why = t; });
        break;
      }
      case 'status': {
        const s = await T.select({
          header: T.miniHeader(j.company), title: 'Status',
          index: STATUSES.indexOf(j.status),
          items: STATUSES.map((x) => ({ label: colorStatus(x), value: x })),
        });
        if (s) edit(id, (x) => { x.status = s.value; if (s.value === 'applied' && !x.appliedAt) x.appliedAt = new Date().toISOString(); });
        break;
      }
      case 'queue': {
        const f = fit(j, getPrefs(data));
        if (!j.queued && !f.ok) { await T.notice('Outside your preferences', [red(f.reasons.join(', ')), '', 'Not queued.'], { color: red }); break; }
        edit(id, (x) => { x.queued = !x.queued; });
        break;
      }
      case 'got': await logMessage(j, 'them'); break;
      case 'me': await logMessage(j, 'me'); break;
      case 'thread': await viewThread(j); break;
      case 'note': {
        const t = await T.input({ title: 'Add note', label: 'Note' });
        if (t) edit(id, (x) => { x.notes.push(t); });
        break;
      }
      case 'rm':
        if (await T.yesNo(`Remove #${j.id} ${j.title} @ ${j.company}?`, 'This deletes the job and its messages.', { danger: true })) {
          const d = load(); d.jobs = d.jobs.filter((x) => x.id !== id); save(d); return;
        }
        break;
    }
  }
}

async function browseJobs(onlyUnread = false) {
  let idx = 0;
  while (true) {
    const data = load();
    const prefs = getPrefs(data);
    let jobs = data.jobs.map((j) => ({ j, f: fit(j, prefs) }));
    if (onlyUnread) jobs = jobs.filter((x) => unread(x.j));
    jobs.sort((a, b) => b.f.ok - a.f.ok || b.f.score - a.f.score);
    if (!jobs.length) {
      await T.notice(onlyUnread ? 'Inbox' : 'No jobs yet', [dim(onlyUnread ? 'No unread replies.' : 'Add one from the main menu.')]);
      return;
    }
    const r = await T.select({
      header: T.miniHeader(onlyUnread ? 'Inbox' : 'Jobs'),
      title: onlyUnread ? 'Unread replies' : 'Your jobs',
      subtitle: 'Best fits first. ● = unread reply',
      index: idx,
      items: jobs.map(({ j, f }) => ({
        label: `${trunc(j.company, 12)} — ${trunc(j.title, 18)}${unread(j) ? ' ' + orange('●') : ''}`,
        value: j.id,
        hint: f.ok ? `${f.score} ${j.status}` : `✗ ${j.status}`,
      })),
      preview: (item, w) => jobPreview(findJob(data, item.value), data, w),
    });
    if (!r) return;
    idx = r.index;
    await jobMenu(r.value);
  }
}

async function overnightScreen() {
  const data = load();
  const queued = data.jobs.filter((j) => j.queued && j.status !== 'applied');
  const ready = queued.filter((j) => j.why).length;
  const r = await T.select({
    header: T.miniHeader('Overnight apply'),
    title: 'Overnight apply',
    subtitle: `${queued.length} queued · ${ready} ready (have a company line)`,
    items: [
      { label: 'Dry run now', value: ['overnight'], hint: 'fills forms, sends nothing' },
      { label: 'Submit now', value: ['overnight', '--submit'], hint: 'sends for real' },
      { label: 'Submit at 02:30', value: ['overnight', '--submit', '--at', '02:30'], hint: 'keep the computer awake' },
      { label: 'Show last report', value: ['overnight', 'report'] },
      { label: 'Queue every job that fits my preferences', value: ['queue', 'add', '--fit'] },
      { label: 'Clear queue', value: ['queue', 'clear'] },
    ],
    warn: {
      title: 'Submit options',
      lines: [
        'Submitting sends applications from your YC account while you are away.',
        'Run a dry run first and check the screenshots. At most 15 per run.',
        'Automating a logged-in account may be against YC’s terms — your call.',
      ],
    },
  });
  if (r) await runCmd(...r.value);
}

function homePreview(item, data, w) {
  const jobs = data.jobs;
  const p = getPrefs(data);
  switch (item.value) {
    case 'overnight': {
      const q = jobs.filter((j) => j.queued && j.status !== 'applied');
      return { title: 'Queue', lines: q.length ? q.map((j) => `#${j.id} ${trunc(j.company, 16)} ${j.why ? green('ready') : red('needs why')}`) : [dim('Queue is empty.')] };
    }
    case 'inbox': {
      const u = jobs.filter(unread);
      return { title: 'Unread', lines: u.length ? u.map((j) => `${orange('●')} ${trunc(j.company, 18)} — ${trunc(j.thread.at(-1).text, w - 24)}`) : [dim('No unread replies.')] };
    }
    case 'prefs':
      return { title: 'Preferences', lines: [
        `categories  ${p.categories.join(', ') || '—'}`, `remote      ${p.remote}`,
        `roles       ${p.roles.join(', ') || '—'}`, `avoid       ${p.avoid.join(', ') || '—'}`,
        `experience  ${p.yearsExperience ?? '—'} yrs`,
      ] };
    case 'theme': return samplePreview();
    default: {
      const applied = jobs.filter((j) => ['applied', 'interview', 'offer', 'rejected', 'ghosted'].includes(j.status)).length;
      const replied = jobs.filter((j) => ['interview', 'offer', 'rejected'].includes(j.status) || (j.thread || []).some((m) => m.from === 'them')).length;
      return { title: 'Pipeline', lines: [...pipeline(jobs, w), '', dim(`${jobs.length} tracked · ${applied} applied · ${applied ? Math.round((replied / applied) * 100) : 0}% replied`)] };
    }
  }
}

async function home() {
  let idx = 0;
  while (true) {
    const data = load();
    const n = data.jobs.filter(unread).length;
    const q = data.jobs.filter((j) => j.queued && j.status !== 'applied').length;
    const r = await T.select({
      header: T.banner,
      title: data.profile?.name ? `Welcome back, ${data.profile.name.split(' ')[0]}` : 'Welcome back',
      subtitle: 'What do you want to do?',
      index: idx,
      items: [
        { label: 'Browse jobs', value: 'jobs', hint: `${data.jobs.length} tracked` },
        { label: 'Add a job', value: 'add' },
        { label: 'Inbox', value: 'inbox', hint: n ? `${n} unread ●` : '' },
        { label: 'Overnight apply', value: 'overnight', hint: q ? `${q} queued` : '' },
        { label: 'Preferences', value: 'prefs' },
        { label: 'Profile', value: 'profile' },
        { label: 'Color theme', value: 'theme', hint: data.theme || 'dark' },
        { label: 'Log in to YC (browser)', value: 'login' },
        { label: 'Quit', value: 'quit' },
      ],
      preview: (item, w) => homePreview(item, data, w),
    });
    if (!r || r.value === 'quit') return;
    idx = r.index;
    switch (r.value) {
      case 'jobs': await browseJobs(); break;
      case 'add': await addJobFlow(); break;
      case 'inbox': await browseJobs(true); break;
      case 'overnight': await overnightScreen(); break;
      case 'prefs': await runCmd('prefs', 'edit'); break;
      case 'profile': await runCmd('init'); break;
      case 'theme': await themeScreen(); break;
      case 'login': await runCmd('browser', 'login'); break;
    }
  }
}

export async function runApp(cmds) {
  commands = cmds;
  const data = load();
  setTheme(data.theme);
  T.enterApp();
  try {
    if (!data.profile) await onboarding();
    await home();
  } finally {
    T.cleanup();
  }
}
