import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import claude from '../src/sources/claude.js';
import codex from '../src/sources/codex.js';
import gemini from '../src/sources/gemini.js';

function folder(files) {
  const dir = mkdtempSync(join(tmpdir(), 'aurafarm-src-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), typeof body === 'string' ? body : JSON.stringify(body));
  }
  return dir;
}
const lines = (...rows) => rows.map((r) => JSON.stringify(r)).join('\n');
const at = (m, d, h = 10) => new Date(2026, m - 1, d, h).toISOString();
const OPUS = 'claude-opus-5-5';
const byDate = (rows) => Object.fromEntries(rows.map((r) => [r.date, r]));
const tokensOn = (rows, date) => rows.filter((t) => t.date === date).reduce((n, t) => n + t.tokens, 0);

test('claude: recounts days after a stale cache and counts each reply once', () => {
  // The cache counted 03-01 as 400 tokens; its transcript shows the 200 it really was, so older days are halved too.
  const dir = folder({
    'stats-cache.json': {
      lastComputedDate: '2026-03-01',
      firstSessionDate: '2026-02-01T10:00:00.000Z',
      dailyActivity: [
        { date: '2026-02-01', messageCount: 10, sessionCount: 1, toolCallCount: 4 },
        { date: '2026-03-01', messageCount: 3, sessionCount: 1, toolCallCount: 0 },
        { date: '2026-03-02', messageCount: 1, sessionCount: 0, toolCallCount: 0 },
      ],
      dailyModelTokens: [
        { date: '2026-02-01', tokensByModel: { [OPUS]: 200 } },
        { date: '2026-03-01', tokensByModel: { [OPUS]: 400 } },
        { date: '2026-03-02', tokensByModel: { [OPUS]: 100 } },
      ],
      modelUsage: { [OPUS]: { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 700, cacheCreationInputTokens: 0 } },
    },
    'projects/p/a.jsonl': lines(
      { type: 'user', timestamp: at(3, 1), message: { content: 'hi' } },
      { type: 'assistant', timestamp: at(3, 1), message: { id: 'm1', model: OPUS, content: [{ type: 'text' }], usage: { cache_read_input_tokens: 200 } } },
      { type: 'assistant', timestamp: at(3, 1), message: { id: 'm1', model: OPUS, content: [{ type: 'text' }], usage: { cache_read_input_tokens: 200 } } },
    ),
    'projects/p/b.jsonl': lines(
      { type: 'user', timestamp: at(3, 2), message: { content: 'go' } },
      { type: 'attachment', timestamp: at(3, 2) },
      { type: 'assistant', timestamp: at(3, 2), message: { id: 'm2', model: OPUS, content: [{ type: 'thinking' }], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 70 } } },
      { type: 'assistant', timestamp: at(3, 2), message: { id: 'm2', model: OPUS, content: [{ type: 'tool_use' }], usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 70 } } },
      { type: 'user', timestamp: at(3, 2), isSidechain: true, message: { content: 'not counted' } },
    ),
    'projects/p/b/subagents/agent-x.jsonl': lines(
      { type: 'user', timestamp: at(3, 2), isSidechain: true, message: { content: 'task' } },
      { type: 'assistant', timestamp: at(3, 2), isSidechain: true, message: { id: 'm3', model: OPUS, content: [{ type: 'text' }], usage: { output_tokens: 50 } } },
    ),
    'projects/p/b/tool-results/ignored.jsonl': lines({ type: 'user', timestamp: at(3, 2) }),
  });
  process.env.CLAUDE_CONFIG_DIR = dir;
  const a = claude.load();
  delete process.env.CLAUDE_CONFIG_DIR;

  const days = byDate(a.daily);
  assert.deepEqual(days['2026-02-01'], { date: '2026-02-01', messages: 10, sessions: 1, toolCalls: 4 }, 'old day kept from the cache');
  assert.deepEqual(days['2026-03-01'], { date: '2026-03-01', messages: 3, sessions: 1, toolCalls: 0 });
  assert.deepEqual(days['2026-03-02'], { date: '2026-03-02', messages: 4, sessions: 1, toolCalls: 1 }, 'partial cache row replaced; subagent messages not counted');
  assert.equal(tokensOn(a.tokens, '2026-02-01'), 100);
  assert.equal(tokensOn(a.tokens, '2026-03-01'), 200);
  assert.equal(tokensOn(a.tokens, '2026-03-02'), 150);
  const u = a.usage[OPUS];
  assert.deepEqual([u.inputTokens, u.outputTokens, Math.round(u.cacheReadInputTokens)], [10, 70, 370], 'usage matches the token rows');
});

test('claude: works from transcripts alone when there is no cache', () => {
  const dir = folder({
    'projects/p/a.jsonl': lines(
      { type: 'user', timestamp: at(5, 1), message: { content: 'hi' } },
      { type: 'assistant', timestamp: at(5, 1), message: { id: 'm1', model: OPUS, content: [], usage: { output_tokens: 5 } } },
    ),
  });
  process.env.CLAUDE_CONFIG_DIR = dir;
  const a = claude.load();
  delete process.env.CLAUDE_CONFIG_DIR;
  assert.deepEqual(a.daily, [{ date: '2026-05-01', messages: 2, sessions: 1, toolCalls: 0 }]);
  assert.deepEqual(a.tokens, [{ date: '2026-05-01', model: OPUS, tokens: 5 }]);
  assert.equal(a.usageSince, '2026-05-01');
});

const sqlite = process.getBuiltinModule?.('node:sqlite');
test('codex: sessions and tokens come from the thread index when rollouts are gone', { skip: !sqlite && 'node:sqlite not available' }, () => {
  const dir = folder({
    'history.jsonl': lines({ session_id: 's1', ts: Date.parse(at(4, 1)) / 1000, text: 'hi' }),
    'sessions/2026/04/02/rollout-b.jsonl': lines(
      { type: 'session_meta', payload: { timestamp: at(4, 2) } },
      { type: 'turn_context', payload: { model: 'gpt-x' } },
      { type: 'response_item', payload: { type: 'message', role: 'user' } },
      { type: 'response_item', payload: { type: 'message', role: 'assistant' } },
      { type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 30, output_tokens: 7, total_tokens: 37 } } } },
    ),
  });
  const db = new sqlite.DatabaseSync(join(dir, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT, created_at INTEGER, model TEXT, tokens_used INTEGER)');
  const insert = db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?)');
  insert.run('a', Date.parse(at(4, 1)) / 1000, 'gpt-x', 500); // rollout deleted
  insert.run('b', Date.parse(at(4, 2)) / 1000, 'gpt-x', 37);
  db.close();

  process.env.CODEX_HOME = dir;
  const a = codex.load();
  delete process.env.CODEX_HOME;
  const sum = (key) => a.daily.reduce((n, d) => n + d[key], 0);
  assert.equal(sum('sessions'), 2, 'one session per thread, rollouts not double counted');
  assert.equal(sum('messages'), 2, 'messages still come from the rollout');
  assert.deepEqual(a.tokens.map((t) => [t.date, t.tokens]), [['2026-04-01', 500], ['2026-04-02', 37]]);
});

test('gemini: reads token counts from chat files', () => {
  const home = folder({
    '.gemini/tmp/h/logs.json': [{ type: 'user', timestamp: at(6, 1), message: 'hi', sessionId: 's' }],
    '.gemini/tmp/h/chats/session-1.json': {
      messages: [
        { type: 'user', timestamp: at(6, 1), content: 'hi' },
        { type: 'gemini', timestamp: at(6, 1), model: 'gemini-x', tokens: { input: 90, output: 10, total: 100 } },
        { type: 'info', timestamp: at(6, 1) },
      ],
    },
  });
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = process.env.USERPROFILE = home;
  const a = gemini.load();
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  assert.equal(a.prompts.length, 1);
  assert.deepEqual(a.tokens, [{ date: '2026-06-01', model: 'gemini-x', tokens: 100 }]);
});
