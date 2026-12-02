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
