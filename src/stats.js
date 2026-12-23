// Pure year-in-review math over the activity the sources load. No I/O, so it is easy to test.
import { dayKey } from './files.js';

// $ per million tokens: [input, output, cache read]. Cache writes cost 1.25x input.
// Sources: Anthropic API price list, Nov 2026; Gemini API price list, Dec 2026. Models not listed get no
// cost; we never guess a price.
const PRICES = {
  'claude-fable-5-2': [8, 40, 0.2],
  'claude-fable-5-1': [10, 50, 0.25],
  'claude-fable-5': [10, 50, 1],
  'claude-mythos-5-2': [8, 40, 0.2],
  'claude-mythos-5-1': [10, 50, 0.25],
  'claude-mythos-5': [10, 50, 1],
  'claude-opus-5-5': [4, 20, 0.2],
  'claude-opus-5': [5, 25, 0.5],
  'claude-opus-4-8': [5, 25, 0.5],
  'claude-opus-4-7': [5, 25, 0.5],
  'claude-opus-4-6': [5, 25, 0.5],
  'claude-sonnet-5-5': [2, 10, 0.1],
  'claude-sonnet-5': [2, 10, 0.2],
  'claude-sonnet-4-6': [3, 15, 0.3],
  'claude-haiku-5-5': [0.1, 0.5, 0.01],
  'claude-haiku-4-5': [1, 5, 0.1],
  'gemini-4-carbon': [4, 20, 0.2],
  'gemini-4-neon': [3, 15, 0.15],
  'gemini-4-hydrogen': [1.5, 7.5, 0.075],
  // shortcut: 3.8 and 3.6 Flash cost half price until 31 Dec 2026; double both rows for 2027 usage.
  'gemini-3.8-flash': [0.75, 3.75, 0.075],
  'gemini-3.6-flash': [0.75, 3.75, 0.075],
  'gemini-3.5-flash': [1.5, 9, 0.15], // no longer on the list; this is what it cost while Google sold it
  'gemini-3.5-flash-lite': [0.3, 2.5, 0.03],
  // shortcut: prompts over 200K tokens cost about double, so this is a floor; price each reply to fix that.
  'gemini-3.1-pro': [2, 12, 0.2],
  'gemini-3-flash': [0.5, 3, 0.05],
};

// Longest matching prefix wins, so 'claude-opus-5-5' does not fall back to 'claude-opus-5'.
function priceFor(model) {
  const key = Object.keys(PRICES)
    .filter((k) => model === k || model.startsWith(k + '-'))
    .sort((a, b) => b.length - a.length)[0];
  return key && PRICES[key];
}

// shortcut: stats-cache does not split 5-minute vs 1-hour cache writes, so all writes use the
// cheaper 5-minute rate (the estimate is a floor). Upgrade if the file starts splitting them.
export function apiCost(modelUsage = {}) {
  let usd = 0;
  const unpriced = [];
  for (const [model, u] of Object.entries(modelUsage)) {
    const p = priceFor(model);
    if (!p) {
      if (!model.startsWith('<')) unpriced.push(model);
      continue;
    }
    const [inp, out, read] = p;
    usd +=
      ((u.inputTokens || 0) * inp +
        (u.outputTokens || 0) * out +
        (u.cacheReadInputTokens || 0) * read +
        (u.cacheCreationInputTokens || 0) * inp * 1.25) /
      1e6;
  }
  return { usd, unpriced };
}

// Adds one { model: usage } map into another. Two tools can use the same model.
export function addUsage(into, usage) {
  for (const [model, u] of Object.entries(usage)) {
    const total = (into[model] ??= {});
    for (const [kind, n] of Object.entries(u)) total[kind] = (total[kind] || 0) + n;
  }
}

export function modelName(id) {
  if (!id.startsWith('claude-')) return id;
  const parts = id.replace(/^claude-/, '').replace(/-\d{8}$/, '').split('-');
  const family = parts.find((p) => !/^\d+$/.test(p)) || id;
  const version = parts.filter((p) => /^\d+$/.test(p)).join('.');
  return `${family[0].toUpperCase()}${family.slice(1)} ${version}`.trim();
}

const dayNum = (key) => {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 864e5;
};

export function longestStreak(dateKeys) {
  const days = [...new Set(dateKeys)].map(dayNum).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  days.forEach((d, i) => {
    run = i > 0 && d - days[i - 1] === 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const compact = (x) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(x);
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);
const sum = (items, f) => items.reduce((s, x) => s + (f(x) || 0), 0);
const ranked = (counts, n) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n);
const tally = (items, keyOf) => {
  const counts = {};
  for (const item of items) {
    const k = keyOf(item);
    if (k) counts[k] = (counts[k] || 0) + 1;
  }
  return counts;
};

// First matching rule wins. Order puts the funniest, most specific traits first.
const ARCHETYPES = [
  [(w) => w.tools.filter((t) => t.share >= 10).length >= 2, 'The AI Situationship', (w) => `${w.tools.map((t) => t.name).join(', ')}. That is not a stack, that is a roster. Each one thinks it is exclusive.`],
  [(w) => w.prompts >= 50 && w.rage.total >= 0.05 * w.prompts, 'The Crashout Coder', (w) => `${fmt(w.rage.total)} prompts sent mid-crashout. It said "You're absolutely right!" and broke it again.`],
  [(w) => w.tokens >= 1e9, 'The Tokenmaxxer', (w) => `${compact(w.tokens)} tokens. Dictionary.com crowned "maxxing" word of the year. You made it a personality.`],
  [(w) => w.nightOwlPct >= 35, 'The 3AM Debugger', (w) => `${w.nightOwlPct}% of your prompts landed between 10pm and 4am. You stay up for the 2am limit reset like it's a drop.`],
  [(w) => w.earlyBirdPct >= 25, 'The Sunrise Shipper', (w) => `${w.earlyBirdPct}% of your prompts landed before 9am. Locked in or never slept. Both count.`],
  [(w) => w.prompts >= 50 && w.lazy.count >= 0.15 * w.prompts, 'The Vibe Delegator', (w) => `${pct(w.lazy.count, w.prompts)}% of your prompts were just "${w.lazy.top}". You are not coding. You are a PM now.`],
  [(w) => w.prompts >= 50 && w.slash.count >= 0.15 * w.prompts, 'The Slash Command Goblin', (w) => `${pct(w.slash.count, w.prompts)}% of your prompts started with a slash. Any% speedrun, keyboard only.`],
  [(w) => (w.longestSession?.messages || 0) >= 2000, 'The Context Window Marathoner', (w) => `One session, ${fmt(w.longestSession.messages)} messages. The model needed a nap. You did not.`],
  [(w) => w.prompts >= 50 && w.manners >= 0.05 * w.prompts, 'The Polite Menace', (w) => `${fmt(w.manners)} pleases and thank-yous. VIP lane when the robots take over.`],
  [(w) => w.weekendPct >= 35, 'The No-Weekends Grinder', (w) => `${w.weekendPct}% of your prompts landed on weekends. Saturday is Friday with worse lighting.`],
  [() => true, 'The Silent Shipper', () => 'No crashouts, no yapping, just commits. Lowkey the scariest one here.'],
];

const LAZY = /^(ok|okay|k|kk|yes|y|yep|yeah|ya|go|go on|go ahead|continue|proceed|do it|sure|next|fix it|fix|done|lgtm|ship it)[\s.!]*$/i;
const FIX_IT = /\b(fix (it|this|that)|still (not working|broken|failing)|doesn'?t work|not working|broke(n)? again)\b/i;
const SWEAR = /\b(wtf|ffs|damn|shit\w*|fuck\w*|bruh|ugh|omg)\b/i;
const isCaps = (t) => (t.match(/[a-z]/gi) || []).length >= 8 && t === t.toUpperCase();

// sources: [{ id, name, activity }] where activity has the shape documented in sources/index.js.
export function computeWrap({ sources, year }) {
  const inYear = (date) => date.startsWith(`${year}-`);
  const promptsOf = (a) => a.prompts.filter((p) => new Date(p.ts).getFullYear() === year);
  const prompts = sources.flatMap((s) => promptsOf(s.activity));
  const dailyRows = sources.flatMap((s) => s.activity.daily.filter((d) => inYear(d.date)));
  const tokenRows = sources.flatMap((s) => s.activity.tokens.filter((t) => inYear(t.date) && !t.model.startsWith('<')));

  const perDay = {};
  for (const d of dailyRows) {
    const day = (perDay[d.date] ??= { date: d.date, messages: 0 });
    day.messages += d.messages;
  }
  const busiest = Object.values(perDay).reduce((best, d) => (d.messages > (best?.messages ?? 0) ? d : best), null);
  const activeDates = [
    ...Object.values(perDay).filter((d) => d.messages > 0).map((d) => d.date),
    ...prompts.map((p) => dayKey(p.ts)),
  ];

  const tokensByModel = {};
  for (const t of tokenRows) tokensByModel[t.model] = (tokensByModel[t.model] || 0) + t.tokens;
  const tokens = sum(Object.values(tokensByModel), (t) => t);

  const hours = Array(24).fill(0);
  for (const p of prompts) hours[new Date(p.ts).getHours()]++;
  const nightOwl = [22, 23, 0, 1, 2, 3].reduce((n, h) => n + hours[h], 0);
  const earlyBird = [5, 6, 7, 8].reduce((n, h) => n + hours[h], 0);

  const longest = sources
    .map((s) => s.activity.longestSession)
    .filter((ls) => ls && new Date(ls.ts).getFullYear() === year)
    .sort((a, b) => b.messages - a.messages)[0];

  const usage = {};
  for (const s of sources) addUsage(usage, s.activity.usage);
  const { usd, unpriced } = apiCost(usage);
  const usageStart = sources.map((s) => s.activity.usageSince).filter(Boolean).sort()[0];

  const slashCounts = tally(prompts, (p) => p.text.match(/^\/[a-z][\w:-]*(?=\s|$)/)?.[0]);
  const lazyCounts = tally(prompts, (p) => p.text.trim().match(LAZY)?.[1].toLowerCase());
  const countMatch = (re) => prompts.filter((p) => re.test(p.text)).length;

  const tools = sources
    .map((s) => ({
      id: s.id,
      name: s.name,
      prompts: promptsOf(s.activity).length,
      messages: sum(s.activity.daily.filter((d) => inYear(d.date)), (d) => d.messages),
      tokens: sum(s.activity.tokens.filter((t) => inYear(t.date)), (t) => t.tokens),
    }))
    .map((t) => ({ ...t, share: pct(t.prompts, prompts.length) }))
    .sort((a, b) => b.prompts - a.prompts);

  const w = {
    year,
    tools,
    messages: sum(dailyRows, (d) => d.messages),
    sessions: sum(dailyRows, (d) => d.sessions),
    toolCalls: sum(dailyRows, (d) => d.toolCalls),
    prompts: prompts.length,
    activeDays: new Set(activeDates).size,
    longestStreak: longestStreak(activeDates),
    busiestDay: busiest,
    tokens,
    models: ranked(tokensByModel, 5).map(([id, t]) => ({ name: modelName(id), pct: pct(t, tokens) })),
    cost: usd >= 0.5 ? { usd: Math.round(usd), allTime: !!usageStart && new Date(usageStart).getFullYear() < year, unpriced } : null,
    longestSession: longest ? { messages: longest.messages, hours: Math.round(longest.ms / 36e5) } : null,
    hours,
    peakHour: prompts.length ? hours.indexOf(Math.max(...hours)) : null,
    nightOwlPct: pct(nightOwl, prompts.length),
    earlyBirdPct: pct(earlyBird, prompts.length),
    weekendPct: pct(prompts.filter((p) => [0, 6].includes(new Date(p.ts).getDay())).length, prompts.length),
    slash: { count: sum(Object.values(slashCounts), (n) => n), top: ranked(slashCounts, 5) },
    manners: countMatch(/\b(please|pls|thanks|thank you|thx|ty)\b/i),
    lazy: { count: sum(Object.values(lazyCounts), (n) => n), top: ranked(lazyCounts, 1)[0]?.[0] ?? null },
    rage: { fixIt: countMatch(FIX_IT), swears: countMatch(SWEAR), caps: prompts.filter((p) => isCaps(p.text)).length },
    longestPrompt: Math.max(0, ...prompts.map((p) => p.text.length)),
  };
  w.rage.total = w.rage.fixIt + w.rage.swears + w.rage.caps;
  const [, name, why] = ARCHETYPES.find(([test]) => test(w));
  w.archetype = { name, why: why(w) };
  return w;
}
