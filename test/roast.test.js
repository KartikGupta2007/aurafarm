import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aura } from '../src/aura.js';
import { roast } from '../src/roast.js';
import { computeWrap } from '../src/stats.js';

const empty = { prompts: [], daily: [], tokens: [], usage: {}, usageSince: null, longestSession: null, statsThrough: null };
const wrapWith = (messages, extra = {}) =>
  computeWrap({
    year: 2026,
    sources: [{ id: 'claude', name: 'Claude Code', activity: { ...empty, daily: [{ date: '2026-04-01', messages, sessions: 1, toolCalls: 0 }], ...extra } }],
  });

test('rank tiers follow message count', () => {
  assert.equal(roast(wrapWith(10)).rank, 'Tourist');
  assert.equal(roast(wrapWith(1000)).rank, 'Regular');
  assert.equal(roast(wrapWith(25000)).rank, 'Yapmaxxer');
  assert.equal(roast(wrapWith(60000)).rank, 'Final boss');
});

test('optional lines are null when there is nothing to roast', () => {
  const r = roast(wrapWith(10));
  for (const key of ['cost', 'slash', 'lazy', 'longest', 'tools', 'weekend']) assert.equal(r[key], null, key);
  assert.match(r.rage, /Unbothered/);
});

test('model line matches the top model family', () => {
  const tokens = (model) => [{ date: '2026-04-01', model, tokens: 9 }];
  assert.match(roast(wrapWith(10, { tokens: tokens('claude-haiku-5-5') })).model, /Haiku/);
  assert.match(roast(wrapWith(10, { tokens: tokens('gpt-6.1-sol') })).model, /GPT/);
});

test('aura adds flexes, subtracts habits, and picks a tier', () => {
  const quiet = aura(wrapWith(10));
  assert.deepEqual(quiet.items, [
    { points: 50, reason: '1-day lock-in streak' },
    { points: 10, reason: 'Showed up 1 day' },
  ]);
  assert.equal(quiet.total, 60);
  assert.equal(quiet.tier, 'NPC');

  const at = (h) => new Date(2026, 3, 1, h).getTime();
  const rude = aura(wrapWith(0, { prompts: Array.from({ length: 20 }, () => ({ text: 'WTF WHY IS THIS BROKEN', ts: at(23) })) }));
  assert.ok(rude.total < 0);
  assert.equal(rude.tier, 'Aura debt');
});
