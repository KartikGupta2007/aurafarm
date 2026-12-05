// Antigravity stores prompts in history.jsonl (CLI) and one file per conversation.
// Conversation bodies are protobuf, so we only use their timestamps to count sessions.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { dayKey, listFiles, readJsonLines } from '../files.js';

export default {
  id: 'antigravity',
  name: 'Antigravity',
  load() {
    const base = join(homedir(), '.gemini');
    const history = readJsonLines(join(base, 'antigravity-cli', 'history.jsonl'));
    const conversations = [
      ...listFiles(join(base, 'antigravity-cli', 'conversations'), /\.db$/),
      ...listFiles(join(base, 'antigravity', 'conversations'), /\.pb$/),
    ];
    if (!history.length && !conversations.length) return null;

    const prompts = history.map((h) => ({ text: h.display ?? '', ts: h.timestamp }));
    return {
      prompts,
      daily: [
        ...prompts.map((p) => ({ date: dayKey(p.ts), messages: 1, sessions: 0, toolCalls: 0 })),
        // shortcut: a conversation is dated by its last change, so long-running ones count on their final day only.
        ...conversations.map((c) => ({ date: dayKey(c.mtime), messages: 0, sessions: 1, toolCalls: 0 })),
      ],
      tokens: [],
      usage: {},
      usageSince: null,
      longestSession: null,
      statsThrough: null,
    };
  },
};
