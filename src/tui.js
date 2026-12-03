// Full-screen terminal UI toolkit: boxes, banner, arrow-key select, text input.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { DIR } from './store.js';
import { accent, bold, dim, red, mute, strip, vlen, pad } from './ui.js';

export const VERSION = '1.1.0';
const out = (s) => process.stdout.write(s);
export const width = () => Math.max(64, Math.min(process.stdout.columns || 100, 120));
const height = () => process.stdout.rows || 30;

// ---- Screen & keys ------------------------------------------------------
export const enterApp = () => out('\x1b[?1049h\x1b[?25l');
export const leaveApp = () => out('\x1b[?25h\x1b[?1049l');

let keyQ = [];
let keyWaiter = null;
let listening = false;
const onKeypress = (str, key = {}) => {
  let name = key.name || '';
  if (key.ctrl && key.name === 'c') name = 'ctrl-c';
  else if (name === 'enter') name = 'return';
  const k = { name, ch: key.ctrl || key.meta ? '' : str || '', ctrl: !!key.ctrl };
  if (keyWaiter) { const w = keyWaiter; keyWaiter = null; w(k); } else keyQ.push(k);
};

function startKeys() {
  if (listening) return;
  listening = true;
  readline.emitKeypressEvents(process.stdin);
  process.stdin.setRawMode(true);
  process.stdin.resume();
  process.stdin.on('keypress', onKeypress);
}
export function stopKeys() {
  if (!listening) return;
  listening = false;
  process.stdin.off('keypress', onKeypress);
  try { process.stdin.setRawMode(false); } catch {}
  process.stdin.pause();
  keyQ = [];
}
export const suspend = () => { stopKeys(); leaveApp(); };
export const resume = () => enterApp();
export const cleanup = () => { stopKeys(); leaveApp(); };

export function readKey() {
  startKeys();
  const k = keyQ.length ? Promise.resolve(keyQ.shift()) : new Promise((r) => { keyWaiter = r; });
  return k.then((key) => {
    if (key.name === 'ctrl-c') { cleanup(); process.exit(130); }
    return key;
  });
}

const paintScreen = (lines) => out('\x1b[H' + lines.map((l) => l + '\x1b[K').join('\n') + '\x1b[J');

// ---- Layout helpers -----------------------------------------------------
export function clip(s, w) {
  if (vlen(s) <= w) return s;
  let o = '', n = 0;
  for (const m of s.matchAll(/\x1b\[[0-9;]*m|[\s\S]/gu)) {
    if (m[0][0] === '\x1b') { o += m[0]; continue; }
    if (n >= w - 1) break;
    o += m[0]; n++;
  }
  return o + '…\x1b[0m';
}

export function wrap(text, w) {
  const lines = [];
  for (const para of String(text).split('\n')) {
    let cur = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      if (cur && cur.length + 1 + word.length > w) { lines.push(cur); cur = word; }
      else cur = cur ? `${cur} ${word}` : word;
    }
    lines.push(cur);
  }
  return lines;
}

export function box(lines, { title = '', width: w = width(), color = dim, titleColor = bold } = {}) {
  const inner = w - 2;
  const t = title ? ` ${title} ` : '';
  const top = color('╭─') + titleColor(t) + color('─'.repeat(Math.max(0, inner - 1 - vlen(t))) + '╮');
  const body = lines.map((l) => color('│') + ' ' + pad(clip(l, inner - 2), inner - 2) + ' ' + color('│'));
  return [top, ...body, color('╰' + '─'.repeat(inner) + '╯')];
}

export function sideBySide(left, right, leftW, gap = 1) {
  const n = Math.max(left.length, right.length);
  const rows = [];
  for (let i = 0; i < n; i++) rows.push(pad(clip(left[i] || '', leftW), leftW) + ' '.repeat(gap) + (right[i] || ''));
  return rows;
}

// ---- Banner -------------------------------------------------------------
// Original mark. Drop your own ASCII art in ~/.yc-apply/logo.txt to replace it.
export function banner() {
  try {
    const custom = fs.readFileSync(path.join(DIR, 'logo.txt'), 'utf8').replace(/\s+$/, '');
    if (custom) {
      // Keeps any colors already in the art; plain art gets the accent color.
      const art = custom.split('\n').map((l) => (l.includes('\x1b[') ? l + '\x1b[0m' : accent(l)));
      const w = Math.max(...art.map(vlen));
      const text = [
        bold(accent('yca')) + dim(`  v${VERSION}`),
        'Apply to startup jobs from your terminal',
        dim(DIR.replace(process.env.HOME || '~', '~')),
      ];
      const pad0 = Math.floor((art.length - text.length) / 2);
      return [...art.map((l, i) => pad(l, w) + '   ' + (text[i - Math.max(0, pad0)] || '')), ''];
    }
  } catch {}
  const mark = ['█   █', ' ▀▄▀ ', '  █  '];
  const text = [
    bold(accent('yca')) + dim(`  v${VERSION}`),
    'Apply to startup jobs from your terminal',
    dim(DIR.replace(process.env.HOME || '~', '~')),
  ];
  return [...mark.map((m, i) => bold(m) + '   ' + (text[i] || '')), ''];
}

export const miniHeader = (crumb = '') => [bold('Y') + '  ' + bold(accent('yca')) + (crumb ? dim('  ›  ' + crumb) : ''), ''];

// ---- Select -------------------------------------------------------------
// items: [{ label, value, hint? }]; preview(item, innerWidth) -> { title, lines }
export function selectFrame(o, i, W = width(), H = height()) {
  const hasPrev = !!o.preview && W >= 88;
  const leftW = hasPrev ? Math.floor((W - 1) * 0.5) : W;
  const prevW = W - leftW - 1;
  const pv = hasPrev && o.items[i] ? o.preview(o.items[i], prevW - 4) : null; // computed first: may set theme
  const lines = [...(typeof o.header === 'function' ? o.header() : o.header || [])];
  if (o.title) lines.push(bold(o.title));
  if (o.subtitle) lines.push(dim(o.subtitle));
  lines.push('');

  const warn = o.warn ? box(o.warn.lines, { title: o.warn.title, color: red, titleColor: (s) => red(bold(s)), width: W }) : [];
  const avail = Math.max(5, H - lines.length - warn.length - 4);
  const start = Math.max(0, Math.min(i - Math.floor(avail / 2), o.items.length - avail));
  const shown = o.items.slice(start, start + avail);
  const left = shown.map((it, k) => {
    const idx = start + k;
    const base = `${String(idx + 1).padStart(2)}. ${it.label}`;
    const hint = it.hint ? '  ' + dim(it.hint) : '';
    return idx === i ? accent('❯ ') + bold(base) + hint : '  ' + base + hint;
  });
  if (o.items.length > avail) left.push(dim(`  ${start + 1}–${start + shown.length} of ${o.items.length}`));

  if (pv) lines.push(...sideBySide(left, box(pv.lines, { title: pv.title, width: prevW }), leftW));
  else lines.push(...left.map((l) => clip(l, W)));
  if (warn.length) lines.push('', ...warn);
  lines.push('', dim(o.footer || '↑/↓ move · Enter select · Esc back'));
  return lines;
}

export async function select(o) {
  let i = Math.min(o.index || 0, o.items.length - 1);
  if (!o.items.length) return null;
  while (true) {
    paintScreen(selectFrame(o, i));
    const k = await readKey();
    const n = o.items.length;
    if (k.name === 'up' || k.ch === 'k') i = (i - 1 + n) % n;
    else if (k.name === 'down' || k.ch === 'j') i = (i + 1) % n;
    else if (k.name === 'home') i = 0;
    else if (k.name === 'end') i = n - 1;
    else if (/^[1-9]$/.test(k.ch) && +k.ch <= n) i = +k.ch - 1;
    else if (k.name === 'return') return { ...o.items[i], index: i };
    else if (k.name === 'escape' || k.ch === 'q' || k.name === 'left') return null;
  }
}

// ---- Text input ---------------------------------------------------------
export async function input({ title, label, initial = '', hint = '', header }) {
  let v = initial;
  while (true) {
    const W = width();
    const lines = [...(header || miniHeader(title)), bold(title), hint ? dim(hint) : '', ''];
    lines.push(...box([`${label}  ${v}${accent('▌')}`], { width: W }));
    lines.push('', dim('Enter confirm · Esc cancel · Ctrl-U clear'));
    paintScreen(lines);
    const k = await readKey();
    if (k.name === 'return') return v.trim();
    if (k.name === 'escape') return null;
    if (k.name === 'backspace') v = v.slice(0, -1);
    else if (k.ctrl && k.name === 'u') v = '';
    else if (k.ch && k.ch >= ' ') v += k.ch;
  }
}

// ---- Notice -------------------------------------------------------------
export async function notice(title, lines, { color = dim } = {}) {
  const W = width();
  const frame = [...miniHeader(), ...box(lines, { title, width: W, color, titleColor: bold }), '', dim('Press any key')];
  paintScreen(frame);
  await readKey();
}

export const yesNo = async (title, subtitle, { danger = false } = {}) => {
  const r = await select({
    header: miniHeader(), title, subtitle,
    items: [{ label: 'No, go back', value: false }, { label: 'Yes', value: true }],
    warn: danger ? { title: 'Careful', lines: [subtitle || 'This cannot be undone.'] } : undefined,
  });
  return !!(r && r.value);
};
export { mute };
