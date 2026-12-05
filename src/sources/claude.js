// Claude Code keeps prompt history in history.jsonl and running totals in stats-cache.json.
// The totals survive transcript cleanup, so they are the only full-year source for messages and tokens.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJson, readJsonLines } from '../files.js';

export default {
  id: 'claude',
  name: 'Claude Code',
  load() {
    const dir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
    const stats = readJson(join(dir, 'stats-cache.json'));
    const history = readJsonLines(join(dir, 'history.jsonl'));
    if (!stats && !history.length) return null;

    const ls = stats?.longestSession;
    return {
      prompts: history.map((h) => ({ text: h.display ?? '', ts: h.timestamp })),
      daily: (stats?.dailyActivity ?? []).map((d) => ({
        date: d.date,
        messages: d.messageCount ?? 0,
        sessions: d.sessionCount ?? 0,
        toolCalls: d.toolCallCount ?? 0,
      })),
      tokens: (stats?.dailyModelTokens ?? []).flatMap((d) =>
        Object.entries(d.tokensByModel ?? {}).map(([model, tokens]) => ({ date: d.date, model, tokens })),
      ),
      usage: stats?.modelUsage ?? {},
      usageSince: stats?.firstSessionDate ?? null,
      longestSession: ls?.timestamp ? { messages: ls.messageCount ?? 0, ms: ls.duration ?? 0, ts: ls.timestamp } : null,
      statsThrough: stats?.lastComputedDate ?? null,
    };
  },
};
