// Aura points: flexes add aura, bad habits cost it. Every line comes from a real number in the wrap.

const n = (x) => Math.round(x).toLocaleString('en-US');
const compact = (x) => Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(x);

// [minimum total, tier, line], highest first.
const TIERS = [
  [5000, 'Aura farmer', 'Generational aura. You mog the leaderboard by opening a terminal.'],
  [2000, 'Mogger', 'Mogging. Not final boss yet, but your timeline should be nervous.'],
  [500, 'Lowkey cooking', 'Lowkey cooking. The arc is loading. Next year could be yours.'],
  [0, 'NPC', 'NPC energy. You spawned, prompted once, and despawned.'],
  [-Infinity, 'Aura debt', 'Aura debt. You owe your AI an apology and a five-star review.'],
];

export function aura(w) {
  const modelSwitches = w.slash.top.find(([command]) => command === '/model')?.[1] ?? 0;
  const sidePieces = w.tools.slice(1).filter((t) => t.prompts > 0);
  const items = [
    [w.longestStreak * 50, `${w.longestStreak}-day lock-in streak`],
    [Math.floor(w.messages / 20), `${n(w.messages)} messages. Yapmaxxing`],
    [w.activeDays * 10, `Showed up ${w.activeDays} ${w.activeDays === 1 ? 'day' : 'days'}`],
    [Math.floor(w.tokens / 1e7), `${compact(w.tokens)} tokens, tokenmaxxed`],
    [w.cost ? Math.floor(w.cost.usd / 10) : 0, `$${n(w.cost?.usd ?? 0)} of compute, casually`],
    [(w.longestSession?.messages ?? 0) >= 1000 ? 500 : 0, 'Survived a 1,000+ message session'],
    [w.manners * 25, `Said please ${w.manners}x. Spared in the uprising`],
    [sidePieces.length * 150, `${w.tools.length} AIs at once. Roster aura`],
    [-w.lazy.count * 10, `Typed "${w.lazy.top}" and dipped (${w.lazy.count}x)`],
    [-w.rage.fixIt * 25, `"fix it" with zero context (${w.rage.fixIt}x)`],
    [-w.rage.swears * 50, `Crashed out at a model (${w.rage.swears}x)`],
    [-w.rage.caps * 100, `ALL CAPS crashout (${w.rage.caps}x)`],
    [-modelSwitches * 20, `Model-hopping, no commitment (${modelSwitches}x)`],
    [w.nightOwlPct >= 25 ? -w.nightOwlPct * 10 : 0, `Waited up for the 2am reset (${w.nightOwlPct}% after 10pm)`],
    [w.weekendPct >= 25 ? -w.weekendPct * 5 : 0, `Never touched grass on weekends (${w.weekendPct}%)`],
  ]
    .filter(([points]) => points !== 0)
    .map(([points, reason]) => ({ points, reason }));

  const total = items.reduce((s, item) => s + item.points, 0);
  const [, tier, line] = TIERS.find(([min]) => total >= min);
  // tiers go to the page too, so the score can climb through them on screen. JSON has no -Infinity: null means no floor.
  return { total, tier, line, items, tiers: TIERS.map(([min, name]) => [Number.isFinite(min) ? min : null, name]) };
}
