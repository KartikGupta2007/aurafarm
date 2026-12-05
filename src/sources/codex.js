// Codex CLI keeps prompts in history.jsonl and one rollout file per session under sessions/.
// Each rollout has a session_meta line (start time), turn_context lines (model) and
// token_count events whose last total is the session's token usage.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dayKey, listFiles, readJsonLines } from '../files.js';

function readSession(path) {
  const lines = readJsonLines(path);
  const meta = lines.find((l) => l.type === 'session_meta')?.payload;
  if (!meta?.timestamp) return null;
  const items = lines.filter((l) => l.type === 'response_item').map((l) => l.payload ?? {});
  const usage = lines.findLast((l) => l.payload?.type === 'token_count' && l.payload.info)?.payload.info.total_token_usage;
  return {
    date: dayKey(meta.timestamp),
    model: lines.find((l) => l.type === 'turn_context')?.payload?.model ?? null,
    messages: items.filter((p) => p.type === 'message' && (p.role === 'user' || p.role === 'assistant')).length,
    toolCalls: items.filter((p) => /call$/.test(p.type ?? '')).length,
    usage,
  };
}

export default {
  id: 'codex',
  name: 'Codex',
  load() {
    const dir = process.env.CODEX_HOME || join(homedir(), '.codex');
    const history = readJsonLines(join(dir, 'history.jsonl'));
    // shortcut: reads every rollout file in full; fine for a yearly run, stream them if heavy users report slowness.
    const sessions = [...listFiles(join(dir, 'sessions'), /\.jsonl$/), ...listFiles(join(dir, 'archived_sessions'), /\.jsonl$/)]
      .map((f) => readSession(f.path))
      .filter(Boolean);
    if (!history.length && !sessions.length) return null;

    const usage = {};
    for (const s of sessions) {
      if (!s.model || !s.usage) continue;
      const u = (usage[s.model] ??= { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 });
      const cached = s.usage.cached_input_tokens ?? 0;
      u.inputTokens += (s.usage.input_tokens ?? 0) - cached;
      u.cacheReadInputTokens += cached;
      u.outputTokens += s.usage.output_tokens ?? 0;
    }

    return {
      prompts: history.map((h) => ({ text: h.text ?? '', ts: h.ts * 1000 })),
      daily: sessions.map((s) => ({ date: s.date, messages: s.messages, sessions: 1, toolCalls: s.toolCalls })),
      tokens: sessions.filter((s) => s.model && s.usage).map((s) => ({ date: s.date, model: s.model, tokens: s.usage.total_tokens ?? 0 })),
      usage,
      usageSince: sessions.reduce((min, s) => (!min || s.date < min ? s.date : min), null),
      longestSession: null,
      statsThrough: null,
    };
  },
};
