// Builds docs/index.html: the recap filled with made-up numbers, so people can see it before they run it.
// GitHub Pages serves the docs folder. Run `npm run demo` after changing the page or the scoring.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { aura } from '../src/aura.js';
import { dayKey } from '../src/files.js';
import { roast } from '../src/roast.js';
import { computeWrap } from '../src/stats.js';

const SITE = 'https://kartikgupta2007.github.io/aurafarm/';
const YEAR = 2026;

// Seeded, so the demo stays the same on every build.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const pick = (items) => items[Math.floor(rand() * items.length)];

const TEXTS = [
  ...Array(90).fill('refactor the auth flow and add tests'),
  ...Array(6).fill('continue'),
  ...Array(2).fill('done'),
  ...Array(5).fill('/resume'),
  ...Array(2).fill('/model opus'),
  ...Array(2).fill('/compact'),
  ...Array(4).fill('please make the button pop, thanks'),
  'fix it',
  'wtf why is this still failing',
  'WHY IS THE BUILD BROKEN AGAIN',
];
// Mostly evenings and late nights.
const HOURS = [0, 0, 1, 1, 2, 10, 11, 12, 14, 15, 16, 17, 19, 20, 21, 21, 22, 22, 23, 23, 23];

function tool(id, name, from, chance, perDay) {
  const prompts = [];
  for (let t = new Date(YEAR, from, 1); t < new Date(YEAR, 11, 6); t.setDate(t.getDate() + 1)) {
    if (rand() > chance) continue;
    for (let i = 0; i < 1 + Math.floor(rand() * perDay); i++) {
      prompts.push({ text: pick(TEXTS), ts: new Date(t.getFullYear(), t.getMonth(), t.getDate(), pick(HOURS), Math.floor(rand() * 60)).getTime() });
    }
  }
  const days = [...new Set(prompts.map((p) => dayKey(p.ts)))];
  return { id, name, prompts, days };
}

const claude = tool('claude', 'Claude Code', 2, 0.8, 12);
const codex = tool('codex', 'Codex', 5, 0.15, 3);
const sources = [
  {
    id: 'claude',
    name: 'Claude Code',
    activity: {
      prompts: claude.prompts,
      daily: claude.days.map((date) => ({ date, messages: 40 + Math.floor(rand() * 260), sessions: 1 + Math.floor(rand() * 3), toolCalls: Math.floor(rand() * 90) })),
      tokens: claude.days.flatMap((date) => [
        { date, model: 'claude-opus-5-5', tokens: Math.floor(rand() * 9e6) },
        { date, model: 'claude-sonnet-5-5', tokens: Math.floor(rand() * 2e6) },
      ]),
      usage: {
        'claude-opus-5-5': { inputTokens: 4e4, outputTokens: 6.1e6, cacheReadInputTokens: 1.05e9, cacheCreationInputTokens: 2.6e7 },
        'claude-sonnet-5-5': { inputTokens: 1e4, outputTokens: 1.2e6, cacheReadInputTokens: 2.3e8, cacheCreationInputTokens: 9e6 },
      },
      usageSince: `${YEAR}-03-01`,
      longestSession: { messages: 1840, ms: 9 * 36e5, ts: new Date(YEAR, 9, 14).toISOString() },
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    activity: {
      prompts: codex.prompts,
      daily: codex.days.map((date) => ({ date, messages: 10 + Math.floor(rand() * 40), sessions: 1, toolCalls: Math.floor(rand() * 20) })),
      tokens: codex.days.map((date) => ({ date, model: 'gpt-5.5', tokens: Math.floor(rand() * 8e5) })),
      usage: {},
      usageSince: null,
      longestSession: null,
    },
  },
];

const w = computeWrap({ sources, year: YEAR });
const data = JSON.stringify({ ...w, roast: roast(w), aura: aura(w), pkg: 'aurafarm', demo: true }).replace(/</g, '\\u003c');

const title = 'Claude Code Wrapped 2026, plus Codex and Gemini CLI | aurafarm';
const description = "Your Claude Code Wrapped for 2026, plus Codex and Gemini CLI: real token counts (Claude Code's /stats counts most replies twice), API cost, streaks and a roast. Run npx aurafarm.";

// The slides are drawn by JavaScript, so crawlers that read raw HTML (search and AI bots) get the README's FAQ instead.
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const plain = (md) => md.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/`/g, '').trim();
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const faq = [...readme.split(/^## FAQ$/m)[1].split(/^## /m)[0].matchAll(/^### (.+)\n\n([\s\S]+?)(?=\n### |\s*$)/gm)]
  .map(([, q, a]) => ({ q: plain(q), a: plain(a) }));
if (faq.length < 3) throw new Error(`README FAQ parse found ${faq.length} questions`);
const noscript = `<noscript><article style="max-width:70ch;margin:40px auto;padding:0 20px;line-height:1.6">
<h1>Claude Code Wrapped 2026: aurafarm, a Spotify Wrapped for Claude Code, Codex and Gemini CLI</h1>
<p>${esc(description)} Everything runs on your machine; nothing is uploaded.</p>
<p>Run <code>npx aurafarm</code>. Source: <a href="https://github.com/KartikGupta2007/aurafarm">github.com/KartikGupta2007/aurafarm</a>. Package: <a href="https://www.npmjs.com/package/aurafarm">npmjs.com/package/aurafarm</a>. Made by <a href="https://kartik.is-a.dev">Kartik Gupta</a>.</p>
${faq.map((f) => `<h2>${esc(f.q)}</h2>\n<p>${esc(f.a)}</p>`).join('\n')}
</article></noscript>`;
const head = `<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${SITE}">
<meta property="og:type" content="website">
<meta property="og:url" content="${SITE}">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="${SITE}card.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${SITE}card.png">
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: 'aurafarm',
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'macOS, Linux, Windows',
  description,
  url: SITE,
  downloadUrl: 'https://www.npmjs.com/package/aurafarm',
  codeRepository: 'https://github.com/KartikGupta2007/aurafarm',
  license: 'https://opensource.org/licenses/MIT',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
}).replace(/</g, '\\u003c')}</script>
<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
}).replace(/</g, '\\u003c')}</script>`;

const template = readFileSync(new URL('../src/template.html', import.meta.url), 'utf8');
const html = template
  .replace(/<title>.*<\/title>/, () => head)
  .replace('<body>', () => `<body>\n${noscript}`)
  .replace('/*__WRAP__*/null', () => data);
const out = new URL('../docs/', import.meta.url);
mkdirSync(out, { recursive: true });
writeFileSync(new URL('index.html', out), html);
copyFileSync(new URL('../assets/card-x.png', import.meta.url), new URL('card.png', out));
copyFileSync(new URL('../README.md', import.meta.url), new URL('llms.txt', out));
writeFileSync(new URL('sitemap.xml', out), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${SITE}</loc><lastmod>${new Date().toISOString().slice(0, 10)}</lastmod></url></urlset>
`);
console.log(`docs/index.html: ${w.archetype.name}, ${aura(w).total} aura, ${w.prompts} prompts`);
