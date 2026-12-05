#!/usr/bin/env node
// Finds the AI coding tools on this machine, scores your year in aura, and serves the result
// on localhost. Reads local files only; nothing is uploaded.
import { readFileSync } from 'node:fs';
import { platform } from 'node:os';
import { spawn } from 'node:child_process';
import { aura } from '../src/aura.js';
import { pickSources } from '../src/picker.js';
import { roast } from '../src/roast.js';
import { serve } from '../src/server.js';
import { detect } from '../src/sources/index.js';
import { computeWrap } from '../src/stats.js';

const args = process.argv.slice(2);
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

if (args.includes('--help') || args.includes('-h')) {
  console.log(`Usage: npx ${pkg.name} [year] [--no-open]

Scores your year with AI coding tools in aura points, then opens a brutally honest
recap in your browser. Supports Claude Code, Codex, Antigravity and Gemini CLI.
Everything stays on your machine.

  year        Year to wrap. Defaults to this year (last year in January).
  --no-open   Start the local page but do not open a browser.`);
  process.exit(0);
}
if (args.includes('--version') || args.includes('-v')) {
  console.log(pkg.version);
  process.exit(0);
}

const now = new Date();
// Run in January and you get the year that just ended.
const year = Number(args.find((a) => /^\d{4}$/.test(a))) || (now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear());

const color = !process.env.NO_COLOR && process.stdout.isTTY;
const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
const n = (x) => x.toLocaleString('en-US');
const signed = (x) => (x >= 0 ? '+' : '-') + n(Math.abs(x));
const promptsIn = (source) => source.activity.prompts.filter((p) => new Date(p.ts).getFullYear() === year).length;
const activeIn = (source) => promptsIn(source) > 0 || source.activity.daily.some((d) => d.date.startsWith(`${year}-`));

console.log(`\n  ${paint('1;35', 'aurafarm')} ${paint('2', `· your ${year} with AI, audited`)}\n`);

const found = detect().filter(activeIn);
if (!found.length) {
  console.error(`  No AI coding activity for ${year} found on this machine.`);
  console.error('  Supported: Claude Code (~/.claude), Codex (~/.codex), Antigravity and Gemini CLI (~/.gemini).');
  process.exit(1);
}

const sources = await pickSources(found, (s) => `${s.name.padEnd(12)} ${paint('2', `${n(promptsIn(s))} ${promptsIn(s) === 1 ? 'prompt' : 'prompts'}`)}`);
const w = computeWrap({ sources, year });
const r = roast(w);
const a = aura(w);

console.log(`\n  ${paint('1;32', `${signed(a.total)} aura`)} ${paint('1', `(${a.tier})`)} ${paint('2', a.line)}`);
console.log(`  ${paint('1', n(w.messages))} messages. ${paint('2', r.messages)}`);
if (w.tokens) console.log(`  ${paint('1', Intl.NumberFormat('en', { notation: 'compact' }).format(w.tokens))} tokens. ${paint('2', r.tokens)}`);
console.log(`  Verdict: ${paint('1;33', w.archetype.name)}. ${paint('2', w.archetype.why)}\n`);
if (w.statsThrough) console.log(paint('2', `  Claude Code totals run through ${w.statsThrough}. Open /stats in Claude Code to refresh them.\n`));

const template = readFileSync(new URL('../src/template.html', import.meta.url), 'utf8');
// Escape "<" so no string from your history can ever close the <script> tag.
const data = JSON.stringify({ ...w, roast: r, aura: a, pkg: pkg.name }).replace(/</g, '\\u003c');
const { url } = await serve(template.replace('/*__WRAP__*/null', () => data));

console.log(`  Your aura report is live at ${paint('1;4', url)}`);
console.log(paint('2', '  Press Ctrl+C when you are done.\n'));

if (!args.includes('--no-open')) {
  const [cmd, ...cmdArgs] = platform() === 'darwin' ? ['open', url] : platform() === 'win32' ? ['cmd', '/c', 'start', '""', url] : ['xdg-open', url];
  spawn(cmd, cmdArgs, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}
