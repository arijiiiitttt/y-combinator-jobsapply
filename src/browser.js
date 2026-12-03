// Optional browser mode (needs: npm i playwright && npx playwright install chromium).
// You log in yourself in a real Chromium window; the session is kept in a local
// profile folder. No password is ever stored by yca.
import path from 'node:path';
import { createRequire } from 'node:module';
import { DIR } from './store.js';
import { ask } from './ui.js';

export const PROFILE_DIR = path.join(DIR, 'browser-profile');
export const HOME_URL = process.env.YCA_HOME_URL || 'https://www.workatastartup.com/';
export const MESSAGES_URL = process.env.YCA_MESSAGES_URL || 'https://www.workatastartup.com/messages';

async function loadPlaywright() {
  const require = createRequire(import.meta.url);
  try { return require('playwright'); } catch {}
  try { return await import('playwright'); } catch {}
  throw new Error('Playwright is not installed. Run:  npm i playwright && npx playwright install chromium');
}

async function launch() {
  const pw = await loadPlaywright();
  const chromium = pw.chromium || pw.default?.chromium;
  return chromium.launchPersistentContext(PROFILE_DIR, { headless: false, viewport: null });
}

export async function login() {
  const ctx = await launch();
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(HOME_URL);
  console.log('Log in to your YC account in the browser window.');
  await ask('Press Enter here once you are logged in');
  await ctx.close();
  console.log('Session saved to ' + PROFILE_DIR);
}

// Opens the job page and tries to paste the draft into the first visible text box.
// It NEVER clicks submit: you review and press Send yourself.
export async function fillApplication(url, text) {
  const ctx = await launch();
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(url);
  let filled = false;
  try {
    const box = page.locator('textarea:visible').first();
    await box.waitFor({ timeout: 8000 });
    await box.fill(text);
    filled = true;
  } catch {}
  console.log(filled
    ? 'Draft pasted into the message box. Review it in the browser, then send it yourself.'
    : 'Could not find a message box (click "Apply" on the page first, or paste the draft manually).');
  const sent = (await ask('Did you send it? (y/N)')).toLowerCase().startsWith('y');
  await ctx.close();
  return sent;
}

// Opens your messages page and prints its visible text so you can read replies in the terminal.
export async function readInbox() {
  const ctx = await launch();
  const page = ctx.pages()[0] || (await ctx.newPage());
  await page.goto(MESSAGES_URL);
  await page.waitForLoadState('networkidle').catch(() => {});
  const text = (await page.locator('body').innerText()).trim();
  await ctx.close();
  return text;
}

// ---- Overnight batch ----------------------------------------------------
// Fills (and optionally submits) each job in one browser session. Returns one
// result per job: { id, state: 'filled'|'submitted'|'no-box'|'no-send'|'error', shot, error }.
export async function runBatch(jobs, { submit = false, headless = true, delayMs = [60000, 180000], shotDir, onResult }) {
  const pw = await loadPlaywright();
  const chromium = pw.chromium || pw.default?.chromium;
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, { headless, viewport: { width: 1280, height: 900 } });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const results = [];
  for (let i = 0; i < jobs.length; i++) {
    const { job, body } = jobs[i];
    const r = { id: job.id, state: 'error' };
    const page = await ctx.newPage();
    try {
      await page.goto(job.url, { waitUntil: 'domcontentloaded', timeout: 30000 });
      let box = page.locator('textarea:visible').first();
      if (!(await box.isVisible().catch(() => false))) {
        // Many apply flows open the message box behind an "Apply" button.
        await page.getByRole('button', { name: /^apply/i }).first().click({ timeout: 5000 }).catch(() => {});
      }
      box = page.locator('textarea:visible').first();
      await box.waitFor({ timeout: 8000 });
      await box.fill(body);
      r.state = 'filled';
      if (submit) {
        const send = page.getByRole('button', { name: /^(send|submit)/i }).first();
        if (await send.isVisible().catch(() => false)) {
          await send.click();
          await page.waitForTimeout(3000);
          r.state = 'submitted';
        } else r.state = 'no-send';
      }
    } catch (e) {
      r.state = r.state === 'filled' ? 'filled' : /waiting for|Timeout/.test(e.message) ? 'no-box' : 'error';
      r.error = e.message.split('\n')[0];
    }
    try {
      r.shot = `${shotDir}/${job.id}-${job.company.replace(/\W+/g, '_')}.png`;
      await page.screenshot({ path: r.shot, fullPage: true });
    } catch {}
    await page.close().catch(() => {});
    results.push(r);
    onResult?.(r);
    if (i < jobs.length - 1) await sleep(delayMs[0] + Math.random() * (delayMs[1] - delayMs[0]));
  }
  await ctx.close();
  return results;
}
