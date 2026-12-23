// The Antigravity app, IDE and CLI each keep a folder under ~/.gemini with the same layout:
//   conversations/<id>.db (or .pb, from older versions)          model and token counts, as protobuf
//   brain/<id>/.system_generated/logs/transcript.jsonl           prompts, replies and tool calls
//   brain/<id>/.system_generated/subagents/<helper id>.json      conversations started by the agent, not by you
// The CLI also logs every prompt in history.jsonl. A .pb file is not readable, so it adds no tokens.
import { homedir } from 'node:os';
import { basename, extname, join } from 'node:path';
import { dayKey, listFiles, readJsonLines, readSqlite } from '../files.js';
import { addUsage } from '../stats.js';

const APPS = ['antigravity', 'antigravity-ide', 'antigravity-cli'];

// Antigravity saves some models only under internal names: a number (MODEL_PLACEHOLDER_M16) or an alias.
// Google can point a number at another model later. The list is from Dec 2026.
const INTERNAL_NAMES = {
  'claude-opus-4-6': ['M26'],
  'claude-sonnet-4-6': ['M35'],
  'gemini-3-flash': ['M18'],
  'gemini-3.1-pro': ['M16', 'M36', 'M37'],
  'gemini-3.5-flash': ['M20', 'M132', 'M133', 'M187', 'gemini-3-flash-a', 'gemini-3-flash-b', 'gemini-3-flash-agent'],
  'gemini-3.8-flash': ['M318', 'M319', 'M320'],
  'gemini-4-argon': ['M668', 'M681', 'gemini-pro-orchestrator-argon', 'gemini-pro-orchestrator-g1-pro'],
  'gemini-4-carbon': ['M667', 'gemini-pro-orchestrator'],
  'gemini-4-hydrogen': ['M525', 'M526', 'M527', 'M528', 'M669', 'gemini-flash-worker-agy'],
  'gemini-4-neon': ['M532', 'M533', 'M534', 'M535', 'M537', 'gemini-pro-orchestrator-neon'],
};
const MODELS = Object.fromEntries(Object.entries(INTERNAL_NAMES).flatMap(([model, names]) => names.map((name) => [name, model])));

// Protobuf numbers use 7 bits per byte; the high bit means another byte follows. Returns [number, next index].
function varint(bytes, i) {
  let n = 0;
  for (let scale = 1; ; scale *= 128) {
    const byte = bytes[i++] ?? 0;
    n += (byte & 127) * scale;
    if (byte < 128) return [n, i];
  }
}

// Decodes one level of a protobuf message into { field number: [values] }. Nested messages and strings stay bytes.
function decode(message) {
  const bytes = message ?? [];
  const fields = {};
  let i = 0;
  while (i < bytes.length) {
    let key, value;
    [key, i] = varint(bytes, i);
    const wire = key % 8;
    if (wire === 0) [value, i] = varint(bytes, i);
    else if (wire === 2) {
      const [length, start] = varint(bytes, i);
      i = start + length;
      value = bytes.subarray(start, i);
    } else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else break;
    (fields[Math.floor(key / 8)] ??= []).push(value);
  }
  return fields;
}
const text = (bytes) => bytes && Buffer.from(bytes).toString('utf8');

function modelOf(chat) {
  // "Claude Opus 4.6 (Thinking)" becomes claude-opus-4-6, the id the other tools use. Labels without a version say too little.
  const label = text(chat[21]?.[0]);
  if (/^(claude|gemini|gpt)\b.*\d/i.test(label)) {
    const id = label.replace(/ \(.*$/, '').toLowerCase().replaceAll(' ', '-');
    return id.startsWith('claude-') ? id.replaceAll('.', '-') : id;
  }
  const attributes = Object.fromEntries((chat[20] ?? []).map(decode).map((pair) => [text(pair[1]?.[0]), text(pair[2]?.[0])]));
  const id = text(chat[19]?.[0]);
  return MODELS[id] ?? MODELS[attributes.model_enum?.replace('MODEL_PLACEHOLDER_', '')] ?? id ?? 'unknown';
}

// One row per model reply. Replies often carry no time of their own, so each takes the time of its first step.
function readReplies(file) {
  const stepSeconds = new Map(readSqlite(file.path, 'SELECT idx, metadata FROM steps', (s) => [s.idx, decode(decode(s.metadata)[1]?.[0])[1]?.[0]]));
  return readSqlite(file.path, 'SELECT data FROM gen_metadata', (row) => {
    const reply = decode(row.data);
    const chat = decode(reply[1]?.[0]);
    const counts = decode(chat[4]?.[0]);
    const count = (field) => counts[field]?.[0] ?? 0;
    const seconds = stepSeconds.get(varint(reply[2]?.[0] ?? [], 0)[0]);
    return {
      id: text(counts[11]?.[0]),
      date: dayKey(seconds ? seconds * 1000 : file.mtime),
      model: modelOf(chat),
      // Input leaves out cached tokens, and output includes thinking.
      usage: { inputTokens: count(2), outputTokens: count(3), cacheCreationInputTokens: count(4), cacheReadInputTokens: count(5) },
    };
  });
}

// A typed prompt is wrapped in <USER_REQUEST>, followed by context the app adds.
const typed = (content) => (typeof content === 'string' ? (content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*(?:<\/USER_REQUEST>|$)/)?.[1] ?? content) : '');

export default {
  id: 'antigravity',
  name: 'Antigravity',
  load() {
    const prompts = [];
    const conversations = new Map();
    const helpers = new Set();
    const logged = new Set(); // apps whose prompts come from history.jsonl

    for (const app of APPS) {
      const dir = join(homedir(), '.gemini', app);
      const history = readJsonLines(join(dir, 'history.jsonl'));
      if (history.length) logged.add(dir);
      prompts.push(...history.map((h) => ({ text: h.display ?? '', ts: h.timestamp })));

      for (const file of listFiles(join(dir, 'conversations'), /\.(db|pb)$/)) {
        // Updates copy conversations from one app's folder to another. Keep the copy used last.
        const id = basename(file.path, extname(file.path));
        if (!(conversations.get(id)?.mtime >= file.mtime)) conversations.set(id, { ...file, dir, logs: join(dir, 'brain', id, '.system_generated') });
      }
    }
    if (!prompts.length && !conversations.size) return null;
    for (const c of conversations.values()) for (const f of listFiles(join(c.logs, 'subagents'), /\.json$/)) helpers.add(basename(f.path, '.json'));

    const daily = [];
    const tokens = [];
    const usage = {};
    const seen = new Set();
    for (const [id, c] of conversations) {
      const steps = readJsonLines(join(c.logs, 'logs', 'transcript.jsonl')).filter((s) => !Number.isNaN(Date.parse(s.created_at)));
      const helper = helpers.has(id);
      if (!helper) daily.push({ date: dayKey(steps[0]?.created_at ?? c.mtime), messages: 0, sessions: 1, toolCalls: 0 });
      for (const s of steps) {
        if (s.type === 'USER_INPUT' && !helper && !logged.has(c.dir)) prompts.push({ text: typed(s.content), ts: Date.parse(s.created_at) });
        // Like Claude Code: a subagent's tokens and tool calls count, but its messages and session do not.
        if (s.type === 'PLANNER_RESPONSE') daily.push({ date: dayKey(s.created_at), messages: helper ? 0 : 1, sessions: 0, toolCalls: s.tool_calls?.length ?? 0 });
      }
      if (!c.path.endsWith('.db')) continue;
      for (const reply of readReplies(c)) {
        const total = Object.values(reply.usage).reduce((n, count) => n + count, 0);
        // A forked conversation repeats the replies it was forked from.
        if (!total || (reply.id && seen.has(reply.id))) continue;
        if (reply.id) seen.add(reply.id);
        tokens.push({ date: reply.date, model: reply.model, tokens: total });
        addUsage(usage, { [reply.model]: reply.usage });
      }
    }

    return {
      prompts,
      daily: [...prompts.map((p) => ({ date: dayKey(p.ts), messages: 1, sessions: 0, toolCalls: 0 })), ...daily],
      tokens,
      usage,
      usageSince: tokens.map((t) => t.date).sort()[0] ?? null,
      longestSession: null,
    };
  },
};
