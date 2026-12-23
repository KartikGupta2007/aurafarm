import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import antigravity from '../src/sources/antigravity.js';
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
function loadFrom(home, source) {
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = process.env.USERPROFILE = home;
  try {
    return source.load();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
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
  const a = loadFrom(home, gemini);
  assert.equal(a.prompts.length, 1);
  assert.deepEqual(a.tokens, [{ date: '2026-06-01', model: 'gemini-x', tokens: 100 }]);
});

const said = (m, d, content) => ({ type: 'USER_INPUT', source: 'USER_EXPLICIT', created_at: at(m, d), content: `<USER_REQUEST>\n${content}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>x</ADDITIONAL_METADATA>` });
const replied = (m, d, ...tools) => ({ type: 'PLANNER_RESPONSE', source: 'MODEL', created_at: at(m, d), tool_calls: tools.map((name) => ({ name })) });
const total = (rows, key) => rows.reduce((n, row) => n + row[key], 0);

test('antigravity: reads the app and IDE from their transcripts', () => {
  const log = (app, id) => `.gemini/${app}/brain/${id}/.system_generated`;
  const home = folder({
    '.gemini/antigravity/conversations/a.pb': 'unreadable',
    [`${log('antigravity', 'a')}/logs/transcript.jsonl`]: lines(said(7, 1, 'please fix'), replied(7, 1, 'view_file', 'run_command'), { type: 'VIEW_FILE', created_at: at(7, 1) }, said(7, 2, 'ok'), replied(7, 2)),
    [`${log('antigravity', 'a')}/subagents/helper.json`]: { conversationId: 'helper' },
    '.gemini/antigravity/conversations/helper.pb': 'unreadable',
    [`${log('antigravity', 'helper')}/logs/transcript.jsonl`]: lines(said(7, 1, 'written by the agent'), replied(7, 1, 'grep_search')),
    '.gemini/antigravity-ide/conversations/b.pb': 'unreadable',
    [`${log('antigravity-ide', 'b')}/logs/transcript.jsonl`]: lines(said(7, 3, 'hello'), replied(7, 3)),
    // The CLI logs prompts in history.jsonl too; they must count once.
    '.gemini/antigravity-cli/history.jsonl': lines({ display: '/model', timestamp: Date.parse(at(7, 4)) }, { display: 'cli', timestamp: Date.parse(at(7, 4)) }),
    '.gemini/antigravity-cli/conversations/c.pb': 'unreadable',
    [`${log('antigravity-cli', 'c')}/logs/transcript.jsonl`]: lines(said(7, 4, 'cli'), replied(7, 4)),
  });
  // An update copied the first conversation into the IDE's folder.
  mkdirSync(join(home, '.gemini/antigravity-ide/conversations'), { recursive: true });
  writeFileSync(join(home, '.gemini/antigravity-ide/conversations/a.pb'), 'unreadable');
  utimesSync(join(home, '.gemini/antigravity-ide/conversations/a.pb'), 1, 1);

  const a = loadFrom(home, antigravity);
  assert.deepEqual(a.prompts.map((p) => p.text).sort(), ['/model', 'cli', 'hello', 'ok', 'please fix'].sort());
  assert.equal(total(a.daily, 'sessions'), 3, 'the copy and the subagent are not sessions of yours');
  assert.equal(total(a.daily, 'messages'), 5 + 4, 'prompts plus replies, without the subagent');
  assert.equal(total(a.daily, 'toolCalls'), 3, 'subagent tool calls count');
  assert.deepEqual(a.tokens, []);
});

test('antigravity: reads tokens and models from conversation databases', { skip: !sqlite && 'node:sqlite not available' }, () => {
  const varint = (n) => (n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))]);
  const field = (number, value) => {
    if (typeof value === 'number') return [...varint(number * 8), ...varint(value)];
    const bytes = typeof value === 'string' ? [...Buffer.from(value)] : value;
    return [...varint(number * 8 + 2), ...varint(bytes.length), ...bytes];
  };
  const reply = (step, id, [input, output, read], model) =>
    Uint8Array.from([...field(1, [...field(4, [...field(2, input), ...field(3, output), ...field(5, read), ...field(11, id)]), ...model]), ...field(2, varint(step))]);
  const placeholder = [...field(19, 'gemini-pro-default'), ...field(20, [...field(1, 'model_enum'), ...field(2, 'MODEL_PLACEHOLDER_M16')])];

  const home = folder({ '.gemini/antigravity/conversations/.keep': '' });
  const save = (id, steps, replies) => {
    const db = new sqlite.DatabaseSync(join(home, `.gemini/antigravity/conversations/${id}.db`));
    db.exec('CREATE TABLE steps (idx INTEGER, metadata BLOB); CREATE TABLE gen_metadata (idx INTEGER, data BLOB)');
    for (const [idx, time] of steps) db.prepare('INSERT INTO steps VALUES (?, ?)').run(idx, Uint8Array.from(field(1, field(1, Date.parse(time) / 1000))));
    replies.forEach((data, idx) => db.prepare('INSERT INTO gen_metadata VALUES (?, ?)').run(idx, data));
    db.close();
  };
  const first = reply(1, 'r1', [1000, 50, 20000], placeholder);
  save('a', [[1, at(8, 1)], [300, at(8, 2)]], [first, reply(300, 'r2', [5, 6, 0], [...field(19, 'x'), ...field(21, 'Gemini 3.1 Pro (Low)')])]);
  save('b', [[0, at(8, 3)]], [
    reply(0, 'r3', [1, 0, 0], field(21, 'Claude Opus 4.6 (Thinking)')),
    reply(0, 'r4', [2, 0, 0], [...field(19, 'gemini-pro-orchestrator-neon'), ...field(21, 'Orchestrator (Neon)')]),
    reply(0, 'r5', [3, 0, 0], field(19, 'some-new-model')),
  ]);
  save('fork', [[1, at(8, 1)]], [first, Uint8Array.from([10, 255])]); // a copied reply and a corrupt one

  const a = loadFrom(home, antigravity);
  assert.deepEqual(a.tokens.sort((x, y) => y.tokens - x.tokens), [
    { date: '2026-08-01', model: 'gemini-3.1-pro', tokens: 21050 },
    { date: '2026-08-02', model: 'gemini-3.1-pro', tokens: 11 },
    { date: '2026-08-03', model: 'some-new-model', tokens: 3 },
    { date: '2026-08-03', model: 'gemini-4-neon', tokens: 2 },
    { date: '2026-08-03', model: 'claude-opus-4-6', tokens: 1 },
  ]);
  assert.deepEqual(a.usage['gemini-3.1-pro'], { inputTokens: 1005, outputTokens: 56, cacheCreationInputTokens: 0, cacheReadInputTokens: 20000 });
  assert.equal(a.usageSince, '2026-08-01');
  assert.equal(total(a.daily, 'sessions'), 3);
});
