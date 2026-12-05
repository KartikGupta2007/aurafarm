// Gemini CLI writes one logs.json per folder under ~/.gemini/tmp/<project hash>/, listing each prompt,
// and a chats/session-*.json per session whose replies carry the model and token counts.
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
    const replies = listFiles(join(homedir(), '.gemini', 'tmp'), /^session-.*\.json$/)
      .flatMap((f) => readJson(f.path)?.messages ?? [])
      .filter((m) => m?.model && m.tokens?.total > 0 && m.timestamp);
    return {
      prompts,
      daily: [
        ...prompts.map((p) => ({ date: dayKey(p.ts), messages: 1, sessions: 0, toolCalls: 0 })),
        ...[...sessionDays.values()].map((date) => ({ date, messages: 0, sessions: 1, toolCalls: 0 })),
      ],
      tokens: replies.map((m) => ({ date: dayKey(m.timestamp), model: m.model, tokens: m.tokens.total })),
      usage: {},
      usageSince: null,
      longestSession: null,
    };
  },
};
