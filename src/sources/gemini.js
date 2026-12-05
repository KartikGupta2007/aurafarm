// Gemini CLI writes one logs.json per folder under ~/.gemini/tmp/<project hash>/, listing each prompt.
// shortcut: only prompts are read. Chat files may carry token counts in newer versions; add them once the format is stable.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dayKey, listFiles, readJson } from '../files.js';

export default {
  id: 'gemini',
  name: 'Gemini CLI',
  load() {
    const logs = listFiles(join(homedir(), '.gemini', 'tmp'), /^logs\.json$/).flatMap((f) => readJson(f.path) ?? []);
    const prompts = logs
      .filter((l) => l.type === 'user' && l.timestamp)
      .map((l) => ({ text: l.message ?? '', ts: Date.parse(l.timestamp), session: l.sessionId }));
    if (!prompts.length) return null;

    const sessionDays = new Map(prompts.map((p) => [p.session, dayKey(p.ts)]));
    return {
      prompts,
      daily: [
        ...prompts.map((p) => ({ date: dayKey(p.ts), messages: 1, sessions: 0, toolCalls: 0 })),
        ...[...sessionDays.values()].map((date) => ({ date, messages: 0, sessions: 1, toolCalls: 0 })),
      ],
      tokens: [],
      usage: {},
      usageSince: null,
      longestSession: null,
      statsThrough: null,
    };
  },
};
