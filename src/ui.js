import readline from "node:readline";
import { spawn } from 'node:child_process';

const tty = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : String(s));
export const bold = c('1');
export const dim = c('2');
export const red = c('31');
export const green = c('32');
export const yellow = c('33');
export const orange = c('38;5;208');

const STATUS_COLOR = {
  saved: dim, drafted: yellow, applied: orange, interview: green,
  offer: (s) => bold(green(s)), rejected: red, ghosted: dim,
};
export const colorStatus = (s) => (STATUS_COLOR[s] || ((x) => x))(s);

let rl = null;
const queue = [];
let waiter = null;
let closed = false;

function getRl() {
  if (rl) return rl;
  rl = readline.createInterface({ input: process.stdin, terminal: false });
  rl.on('line', (l) => {
    if (waiter) { const w = waiter; waiter = null; w(l); } else queue.push(l);
  });
  rl.on('close', () => {
    closed = true;
    if (waiter) { const w = waiter; waiter = null; w(''); }
  });
  return rl;
}

export async function ask(question, def = '') {
  getRl();
  process.stdout.write(`${question}${def ? dim(` [${def}]`) : ''}: `);
  const line = queue.length ? queue.shift() : closed ? '' : await new Promise((r) => { waiter = r; });
  if (!process.stdin.isTTY) process.stdout.write('\n');
  const a = line.trim();
  return a || def;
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
  const strip = (s) => String(s).replace(/\x1b\[[0-9;]*m/g, '');
  const widths = cols.map((col) =>
    Math.max(col.label.length, ...rows.map((r) => strip(col.get(r)).length)));
  const line = (cells) => cells.map((cell, i) => cell + ' '.repeat(widths[i] - strip(cell).length)).join('  ');
  console.log(bold(line(cols.map((col) => col.label))));
  console.log(dim(widths.map((w) => '─'.repeat(w)).join('  ')));
  for (const r of rows) console.log(line(cols.map((col) => String(col.get(r)))));
}
