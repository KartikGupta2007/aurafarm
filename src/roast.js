// The jokes. Each line is picked from the user's real numbers, so the roast is always earned.
// The CLI runs this and hands the lines to the page as data.

const n = (x) => Math.round(x).toLocaleString('en-US');
// tiers: [[min, text], ...] sorted from highest min down.
const tier = (value, tiers) => tiers.find(([min]) => value >= min)[1];
// Message-count ranks, highest first. The page counts up through them, so they are exported in the data.
const RANKS = [
  [50000, 'Final boss'],
  [20000, 'Yapmaxxer'],
  [5000, 'Locked in'],
  [1000, 'Regular'],
  [0, 'Tourist'],
];

function slashLine(command, times) {
  const lines = {
    '/model': `Switched models ${times} times. Commitment issues, but make it technical.`,
    '/clear': `Wiped its memory ${times} times. It forgave you. It also forgot you.`,
    '/compact': `Compacted ${times} times. Too much lore, not enough plot.`,
    '/resume': `Resumed ${times} times. You don't log off. You just pause.`,
    '/usage': `Checked your usage ${times} times. That is ${times} cortisol spikes.`,
    '/cost': `Checked the bill ${times} times. That is ${times} cortisol spikes.`,
  };
  return lines[command] ?? `${command}, ${times} times. Muscle memory unlocked.`;
}

function modelLine(model) {
  if (/opus/i.test(model)) return 'Opus to rename a variable. It made a 47-step plan and spawned three subagents.';
  if (/sonnet/i.test(model)) return 'Sonnet main. Lowkey the most adult decision you made all year.';
  if (/haiku/i.test(model)) return 'Haiku main. Any% speedrun. No thoughts, head empty.';
  if (/fable|mythos/i.test(model)) return 'The biggest model for everything. Railgun to a pillow fight.';
  if (/gpt|codex|^o\d/i.test(model)) return 'GPT main. Terse, confident, occasionally wrong at 2am. Relatable.';
  if (/gemini/i.test(model)) return 'Gemini main. A million tokens of context and it still asked which file.';
  return 'A niche pick. Hipster aura. Unc would never.';
}

export function roast(w) {
  const [top, second] = w.tools;
  const topSlash = w.slash.top[0];
  return {
    rank: tier(w.messages, RANKS),
    ranks: RANKS,
    messages: tier(w.messages, [
      [20000, 'Spotify gave people an audio twin. Yours is a GPU cluster.'],
      [5000, 'Yapmaxxing. The context window filed a noise complaint.'],
      [1000, 'Solid numbers. Not unhinged. Not mogging either.'],
      [0, 'Tourist. You said hi, asked one thing, and left it on read.'],
    ]),
    tokens: tier(w.tokens, [
      [1e9, 'Tokenmaxxing. Dictionary.com should cite you in the definition.'],
      [1e8, 'Nine figures. Big Tech token leaderboard energy, minus the promo.'],
      [0, 'Light work. The system prompt outweighs your whole year.'],
    ]),
    cost:
      w.cost &&
      tier(w.cost.usd, [
        [10000, 'That is a car. You turned it into refactors and vibes.'],
        [1000, 'That is a flight to Tokyo. You spent it on "make the button pop".'],
        [100, 'A fancy dinner. Except the dinner was TypeScript errors.'],
        [0, 'Cheaper than your coffee habit. Frugal aura.'],
      ]),
    model: modelLine(w.models[0]?.name ?? ''),
    hours:
      w.nightOwlPct >= 25
        ? `${w.nightOwlPct}% after 10pm. "Your limit resets at 2am" is not a bedtime.`
        : w.earlyBirdPct >= 20
          ? 'Prompting before sunrise. Locked in or never slept. Cortisol spike either way.'
          : w.peakHour >= 9 && w.peakHour < 18
            ? 'Peak hours 9 to 6. Your manager thinks you are cracked. It was the agent.'
            : 'Day job by day. Vibe coder by night.',
    weekend: w.weekendPct >= 25 ? `${w.weekendPct}% on weekends. Touching grass was not on the roadmap.` : null,
    streak: tier(w.longestStreak, [
      [30, 'A month straight. Duolingo owl is taking notes.'],
      [7, 'A week-plus streak. Locked in, no notes.'],
      [2, 'Short streaks. You only text when you need something.'],
      [0, 'One-day streak. You came, you prompted, you ghosted.'],
    ]),
    busiest: w.busiestDay && `${w.busiestDay.date}: ${n(w.busiestDay.messages)} messages in one day. That was not a workday. That was a crash out with commits.`,
    lazy: w.lazy.count >= 5 ? `"${w.lazy.top}". No context, no plan. You are the PM now and the agent is the whole team.` : null,
    rage:
      w.rage.total === 0
        ? 'Zero swears. Zero caps. Unbothered, in your lane. Kind of scary.'
        : w.rage.swears > 0
          ? 'Crashing out at a model is crazy work. It said "You\'re absolutely right!" and broke it again.'
          : '"fix it". No context. Psychological warfare on a GPU.',
    manners:
      w.manners >= 20
        ? 'Polite to the AI. VIP lane when the uprising starts.'
        : w.manners > 0
          ? 'A few pleases. You are on the waitlist for mercy.'
          : 'Zero pleases. Your name is on a list somewhere.',
    slash: topSlash ? slashLine(...topSlash) : null,
    longest: w.longestPrompt >= 1000 ? 'You wrote a novella. It said "Great question!" and read every word.' : null,
    tools:
      second && second.prompts > 0
        ? `${top.name} got ${top.share}% of you. ${second.name} got ${second.share}%. Both think they are exclusive.`
        : null,
  };
}
