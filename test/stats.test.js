import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiCost, computeWrap, longestStreak, modelName } from '../src/stats.js';

// Local-time timestamps, so hour and weekday checks pass in every time zone.
const at = (y, m, d, hour = 12) => new Date(y, m - 1, d, hour).getTime();
const prompt = (text, ts) => ({ text, ts });
const empty = { prompts: [], daily: [], tokens: [], usage: {}, usageSince: null, longestSession: null };
const source = (id, activity) => ({ id, name: id, activity: { ...empty, ...activity } });
const wrap = (activity, year = 2026) => computeWrap({ sources: [source('claude', activity)], year });

const claude = {
  daily: [
    { date: '2025-12-31', messages: 999, sessions: 9, toolCalls: 99 },
    { date: '2026-03-01', messages: 100, sessions: 2, toolCalls: 10 },
    { date: '2026-03-02', messages: 300, sessions: 1, toolCalls: 30 },
  ],
  tokens: [
    { date: '2025-12-31', model: 'claude-opus-5-5', tokens: 5_000 },
    { date: '2026-03-01', model: 'claude-opus-5-5', tokens: 750 },
    { date: '2026-03-01', model: 'claude-sonnet-5-5', tokens: 250 },
    { date: '2026-03-01', model: '<synthetic>', tokens: 40 },
  ],
  usage: { 'claude-opus-5-5': { inputTokens: 1e6, outputTokens: 1e6, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } },
  usageSince: '2025-06-01T10:00:00.000Z',
  longestSession: { ts: '2026-03-02T10:00:00.000Z', ms: 7_200_000, messages: 300 },
};

test('only counts the requested year', () => {
  const w = wrap({ ...claude, prompts: [prompt('old', at(2025, 12, 30)), prompt('new', at(2026, 3, 3))] });
  assert.equal(w.messages, 400);
  assert.equal(w.sessions, 3);
  assert.equal(w.toolCalls, 40);
  assert.equal(w.prompts, 1);
  assert.equal(w.tokens, 1000, 'ignores 2025 tokens and internal models');
  assert.deepEqual(w.busiestDay, { date: '2026-03-02', messages: 300 });
  assert.deepEqual(w.longestSession, { messages: 300, hours: 2 });
});

test('merges activity days and prompt days into one streak', () => {
  const w = wrap({ ...claude, prompts: [prompt('hi', at(2026, 3, 3))] });
  assert.equal(w.activeDays, 3);
  assert.equal(w.longestStreak, 3);
});

test('longestStreak handles duplicates, gaps and month ends', () => {
  assert.equal(longestStreak([]), 0);
  assert.equal(longestStreak(['2026-01-31', '2026-02-01', '2026-02-01', '2026-02-02', '2026-02-09']), 3);
});

test('model shares and names', () => {
  assert.deepEqual(wrap(claude).models, [{ name: 'Opus 5.5', pct: 75 }, { name: 'Sonnet 5.5', pct: 25 }]);
  assert.equal(modelName('claude-sonnet-4-5-20250929'), 'Sonnet 4.5');
  assert.equal(modelName('claude-3-5-sonnet-20241022'), 'Sonnet 3.5');
  assert.equal(modelName('gpt-6.1-sol'), 'gpt-6.1-sol', 'other vendors keep their own ids');
});

test('apiCost prices known models and lists unknown ones', () => {
  const million = { inputTokens: 1e6, outputTokens: 1e6, cacheReadInputTokens: 1e6, cacheCreationInputTokens: 1e6 };
  // Opus 5.5: $4 in + $20 out + $0.20 cache read + $5 cache write (1.25 x $4)
  assert.equal(apiCost({ 'claude-opus-5-5': million }).usd, 29.2);
  // Longest prefix wins: Opus 5 is $5 / $25 / $0.50, cache write $6.25
  assert.equal(apiCost({ 'claude-opus-5': million }).usd, 36.75);
  // Gemini 3.1 Pro: $2 in + $12 out + $0.20 cache read. Flash-Lite must not fall back to Flash.
  assert.equal(apiCost({ 'gemini-3.1-pro': { ...million, cacheCreationInputTokens: 0 } }).usd, 14.2);
  assert.equal(apiCost({ 'gemini-3.5-flash-lite': { inputTokens: 1e6 } }).usd, 0.3);
  assert.deepEqual(apiCost({ 'gpt-6.1-sol': million, '<synthetic>': million }), { usd: 0, unpriced: ['gpt-6.1-sol'] });
});

test('cost is labelled all-time when usage started in an earlier year', () => {
  assert.deepEqual(wrap(claude).cost, { usd: 24, allTime: true, unpriced: [] });
});

test('cost adds up when two tools use the same model', () => {
  const usage = { 'claude-opus-4-6': { inputTokens: 1e6 } };
  assert.equal(computeWrap({ year: 2026, sources: [source('claude', { usage }), source('antigravity', { usage })] }).cost.usd, 10);
  assert.equal(wrap({ usage: { 'claude-opus-4-6': { inputTokens: 1e4 } } }).cost, null, 'never shows $0');
});

test('reads habits from prompt text without keeping the text', () => {
  const w = wrap({
    prompts: [
      prompt('/model opus', at(2026, 5, 4, 23)),
      prompt('/model', at(2026, 5, 4, 23)),
      prompt('/Users/dev/pasted/path.png', at(2026, 5, 4, 23)),
      prompt('ok', at(2026, 5, 4, 1)),
      prompt('Continue.', at(2026, 5, 4, 1)),
      prompt('wtf, fix it please', at(2026, 5, 4, 2)),
      prompt('WHY IS THIS BROKEN', at(2026, 5, 4, 14), '/home/dev/other'),
    ],
  });
  assert.deepEqual(w.slash.top, [['/model', 2]], 'pasted paths are not commands');
  assert.equal(w.lazy.count, 2);
  assert.deepEqual(w.rage, { fixIt: 1, swears: 1, caps: 1, total: 3 });
  assert.equal(w.manners, 1);
  assert.equal(w.peakHour, 23);
  assert.equal(w.nightOwlPct, 86);
  assert.equal(w.cost, null);
});

test('combines several tools and ranks them by prompts', () => {
  const w = computeWrap({
    year: 2026,
    sources: [
      source('claude', { prompts: [prompt('a', at(2026, 1, 1)), prompt('b', at(2026, 1, 2)), prompt('c', at(2026, 1, 3))] }),
      source('codex', { prompts: [prompt('d', at(2026, 1, 4))], daily: [{ date: '2026-01-04', messages: 5, sessions: 1, toolCalls: 2 }] }),
    ],
  });
  assert.equal(w.prompts, 4);
  assert.equal(w.longestStreak, 4, 'days from different tools join one streak');
  assert.deepEqual(w.tools.map((t) => [t.id, t.prompts, t.share]), [['claude', 3, 75], ['codex', 1, 25]]);
  assert.equal(w.archetype.name, 'The AI Situationship');
});

test('archetype follows the first matching rule', () => {
  const late = Array.from({ length: 60 }, (_, i) => prompt(`refactor step ${i}`, at(2026, 2, 10, 23)));
  assert.equal(wrap({ prompts: late }).archetype.name, 'The 3AM Debugger');

  const angry = late.map((p, i) => (i < 5 ? { ...p, text: 'it is still not working' } : p));
  assert.equal(wrap({ prompts: angry }).archetype.name, 'The Crashout Coder');

  assert.equal(wrap({ prompts: late, tokens: [{ date: '2026-02-10', model: 'claude-opus-5-5', tokens: 2e9 }] }).archetype.name, 'The Tokenmaxxer');

  assert.equal(wrap({ prompts: [prompt('add tests', at(2026, 2, 10, 12))] }).archetype.name, 'The Silent Shipper');
});
