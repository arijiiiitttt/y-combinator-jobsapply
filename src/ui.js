import readline from 'node:readline';
import { spawn } from 'node:child_process';

// ---- Themes -------------------------------------------------------------
export const THEMES = {
  dark:                  { label: 'Dark mode',                          accent: 208, good: 114, bad: 203, warn: 221, mute: 245 },
  light:                 { label: 'Light mode',                         accent: 166, good: 28,  bad: 160, warn: 130, mute: 240 },
  solarized:             { label: 'Solarized',                          accent: 166, good: 64,  bad: 160, warn: 136, mute: 244 },
  'colorblind-friendly': { label: 'Colorblind-friendly (blue/orange)',  accent: 208, good: 33,  bad: 197, warn: 220, mute: 245 },
  ansi:                  { label: 'ANSI colors only',                   ansi: true, accent: '33', good: '32', bad: '31', warn: '33;1', mute: '90' },
};
let T = THEMES.dark;
export const setTheme = (name) => { T = THEMES[name] || THEMES.dark; };

const useColor = () => (process.stdout.isTTY || process.env.FORCE_COLOR) && !process.env.NO_COLOR;
const paint = (code, s) => (useColor() ? `\x1b[${code}m${s}\x1b[0m` : String(s));
const fg = (n) => (T.ansi ? n : `38;5;${n}`);

export const bold = (s) => paint('1', s);
export const dim = (s) => paint(fg(T.mute), s);
export const inverse = (s) => paint('7', s);
export const orange = (s) => paint(fg(T.accent), s);
export const accent = orange;
export const green = (s) => paint(fg(T.good), s);
export const red = (s) => paint(fg(T.bad), s);
export const yellow = (s) => paint(fg(T.warn), s);
export const mute = (s) => paint(fg(T.mute), s);

const STATUS_COLOR = {
  saved: mute, drafted: yellow, applied: orange, interview: green,
  offer: (s) => bold(green(s)), rejected: red, ghosted: mute,
};
export const colorStatus = (s) => (STATUS_COLOR[s] || ((x) => x))(s);

// ---- String helpers -----------------------------------------------------
export const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
export const vlen = (s) => [...strip(s)].length;
export const pad = (s, w) => s + ' '.repeat(Math.max(0, w - vlen(s)));

// ---- Prompts (cooked mode) ---------------------------------------------
const queue = [];
let waiter = null;
let closed = false;
let pipedRl = null;

function getPipedRl() {
  if (pipedRl) return pipedRl;
  pipedRl = readline.createInterface({ input: process.stdin, terminal: false });
  pipedRl.on('line', (l) => {
    if (waiter) { const w = waiter; waiter = null; w(l); } else queue.push(l);
  });
  pipedRl.on('close', () => {
    closed = true;
    if (waiter) { const w = waiter; waiter = null; w(''); }
  });
  return pipedRl;
}

export async function ask(question, def = '') {
  const label = `${question}${def ? dim(` [${def}]`) : ''}: `;
  if (process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    return new Promise((res) => rl.question(label, (a) => { rl.close(); res(a.trim() || def); }));
  }
  getPipedRl();
  process.stdout.write(label);
  const line = queue.length ? queue.shift() : closed ? '' : await new Promise((r) => { waiter = r; });
  process.stdout.write('\n');
  return line.trim() || def;
}

export async function confirm(question, def = true) {
  const a = (await ask(`${question} ${def ? '(Y/n)' : '(y/N)'}`)).toLowerCase();
  return a ? a.startsWith('y') : def;
}

export function openUrl(url) {
  const [cmd, args] =
    process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : ['xdg-open', [url]];
  try {
    const p = spawn(cmd, args, { stdio: 'ignore', detached: true });
    p.on('error', () => console.log(`Could not open a browser. Open manually:\n  ${url}`));
    p.unref();
  } catch {
    console.log(`Open manually:\n  ${url}`);
  }
}

export function table(rows, cols) {
  const widths = cols.map((col) =>
    Math.max(col.label.length, ...rows.map((r) => vlen(String(col.get(r))))));
  const line = (cells) => cells.map((cell, i) => pad(cell, widths[i])).join('  ');
  console.log(bold(line(cols.map((col) => col.label))));
  console.log(dim(widths.map((w) => '─'.repeat(w)).join('  ')));
  for (const r of rows) console.log(line(cols.map((col) => String(col.get(r)))));
}
