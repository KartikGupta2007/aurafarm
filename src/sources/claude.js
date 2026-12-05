// Claude Code keeps prompt history in history.jsonl and running totals in stats-cache.json.
// The totals survive transcript cleanup, so they are the only full-year source for messages and tokens.
// But Claude Code only refreshes them when you open /stats, so they can be weeks old, and they count
// tokens twice or more. The session transcripts fix both for every day they still cover.
import { homedir } from 'node:os';
import { join, relative } from 'node:path';
import { dayKey, listFiles, readJson, readJsonLines } from '../files.js';

// The transcript entries /stats counts as messages.
const COUNTED = new Set(['user', 'assistant', 'attachment', 'system']);
const blankUsage = () => ({ inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 });
const usageTotal = (u) => (u.inputTokens || 0) + (u.outputTokens || 0) + (u.cacheReadInputTokens || 0) + (u.cacheCreationInputTokens || 0);

// Counts messages, sessions and tool calls per day with the rules /stats uses. Tokens differ on purpose:
// a reply is saved as one entry per content block, each repeating the reply's usage, and /stats adds
// every copy. We count each reply once.
function readTranscripts(dir) {
  const days = {};
  const usage = {}; // date -> model -> usage
  const sessions = [];
  const seen = new Set();
  const day = (date) => (days[date] ??= { date, messages: 0, sessions: 0, toolCalls: 0 });
  const root = join(dir, 'projects');

  for (const file of listFiles(root, /\.jsonl$/)) {
    // Sessions sit at projects/<folder>/<id>.jsonl; subagents at projects/<folder>/<id>/subagents/agent-<id>.jsonl.
    const parts = relative(root, file.path).split(/[\\/]/);
    const subagent = parts.length === 4 && parts[2] === 'subagents' && parts[3].startsWith('agent-');
    if (parts.length !== 2 && !subagent) continue;

    const entries = readJsonLines(file.path).filter(
      (e) => COUNTED.has(e.type) && !Number.isNaN(Date.parse(e.timestamp)) && (subagent || !e.isSidechain),
    );
    if (!entries.length) continue;

    // Like /stats: a subagent's tokens and tool calls count, but its messages and session do not.
    const start = Date.parse(entries[0].timestamp);
    if (!subagent) {
      day(dayKey(start)).sessions++;
      sessions.push({ messages: entries.length, ms: Date.parse(entries.at(-1).timestamp) - start, ts: entries[0].timestamp });
    }
    for (const e of entries) {
      const row = day(dayKey(Date.parse(e.timestamp)));
      if (!subagent) row.messages++;
      if (e.type !== 'assistant') continue;
      const content = e.message?.content;
      if (Array.isArray(content)) row.toolCalls += content.filter((b) => b?.type === 'tool_use').length;
      const { usage: u, model, id } = e.message ?? {};
      if (!u || !model || model.startsWith('<') || (id && seen.has(id))) continue;
      if (id) seen.add(id);
      const total = ((usage[row.date] ??= {})[model] ??= blankUsage());
      total.inputTokens += u.input_tokens || 0;
      total.outputTokens += u.output_tokens || 0;
      total.cacheReadInputTokens += u.cache_read_input_tokens || 0;
      total.cacheCreationInputTokens += u.cache_creation_input_tokens || 0;
    }
  }
  return { days, usage, longest: sessions.sort((a, b) => b.messages - a.messages)[0] ?? null };
}

export default {
  id: 'claude',
  name: 'Claude Code',
  load() {
    const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    const stats = readJson(join(dir, 'stats-cache.json'));
    const history = readJsonLines(join(dir, 'history.jsonl'));

    const tx = readTranscripts(dir);
    if (!stats && !history.length && !Object.keys(tx.days).length) return null;

    // Claude Code deletes transcripts after 30 days, so the cache is the only record of older days.
    // A day comes from the transcripts when they still hold everything the cache counted for it, and
    // always after lastComputedDate (the cache may hold a partial row for one of those days).
    const through = stats?.lastComputedDate ?? '';
    const cacheDays = new Map((stats?.dailyActivity ?? []).map((row) => [row.date, row]));
    const live = (date) => !cacheDays.has(date) || date > through || (tx.days[date]?.messages ?? 0) >= (cacheDays.get(date).messageCount ?? 0);

    const cachedTokens = (stats?.dailyModelTokens ?? []).flatMap((row) =>
      Object.entries(row.tokensByModel ?? {}).map(([model, tokens]) => ({ date: row.date, model, tokens })),
    );
    const liveTokens = Object.entries(tx.usage)
      .filter(([date]) => live(date))
      .flatMap(([date, models]) => Object.entries(models).map(([model, u]) => ({ date, model, tokens: usageTotal(u), u })));
    // Older cached days carry the same overcount, but their transcripts are gone. Scale them by the
    // overcount measured on the days both sources still cover.
    const overlap = (t) => live(t.date) && cacheDays.has(t.date) && t.date <= through;
    const cacheOverlap = cachedTokens.filter(overlap).reduce((n, t) => n + t.tokens, 0);
    const scale = cacheOverlap ? Math.min(1, liveTokens.filter(overlap).reduce((n, t) => n + t.tokens, 0) / cacheOverlap) : 1;

    // modelUsage is a running total over every cached day, so take the share of the replaced days back out.
    const replaced = {};
    for (const t of cachedTokens) if (live(t.date)) replaced[t.model] = (replaced[t.model] || 0) + t.tokens;
    const usage = {};
    for (const [model, u] of Object.entries(stats?.modelUsage ?? {})) {
      const total = usageTotal(u);
      const keep = total ? Math.max(0, 1 - (replaced[model] || 0) / total) * scale : scale;
      usage[model] = blankUsage();
      for (const k of Object.keys(usage[model])) usage[model][k] = (u[k] || 0) * keep;
    }
    for (const { model, u } of liveTokens) {
      usage[model] ??= blankUsage();
      for (const k of Object.keys(u)) usage[model][k] += u[k];
    }

    const ls = stats?.longestSession;
    const longest = [ls?.timestamp && { messages: ls.messageCount ?? 0, ms: ls.duration ?? 0, ts: ls.timestamp }, tx.longest]
      .filter(Boolean)
      .sort((a, b) => b.messages - a.messages)[0];

    return {
      prompts: history.map((h) => ({ text: h.display ?? '', ts: h.timestamp })),
      daily: [
        ...[...cacheDays.values()].filter((row) => !live(row.date)).map((row) => ({
          date: row.date,
          messages: row.messageCount ?? 0,
          sessions: row.sessionCount ?? 0,
          toolCalls: row.toolCallCount ?? 0,
        })),
        ...Object.values(tx.days).filter((row) => live(row.date)),
      ],
      tokens: [
        ...cachedTokens.filter((t) => !live(t.date)).map((t) => ({ ...t, tokens: Math.round(t.tokens * scale) })),
        ...liveTokens.map(({ date, model, tokens }) => ({ date, model, tokens })),
      ],
      usage,
      usageSince: stats?.firstSessionDate ?? Object.keys(tx.days).sort()[0] ?? null,
      longestSession: longest ?? null,
    };
  },
};
