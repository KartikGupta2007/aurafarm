// Every source turns one tool's local files into the same shape, so the rest of the app is tool-agnostic.
//
// load() returns null when the tool is not on this machine, otherwise:
// {
//   prompts:  [{ text, ts }]                                what you typed (any year; ts in ms)
//   daily:    [{ date: 'YYYY-MM-DD', messages, sessions, toolCalls }]   rows may repeat a date; they are summed
//   tokens:   [{ date, model, tokens }]
//   usage:    { [model]: { inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens } }
//   usageSince: earliest date `usage` covers, or null
//   longestSession: { messages, ms, ts } | null
//   statsThrough: last date the tool's own totals cover, or null
// }
import antigravity from './antigravity.js';
import claude from './claude.js';
import codex from './codex.js';
import gemini from './gemini.js';

export const SOURCES = [claude, codex, antigravity, gemini];

export function detect() {
  return SOURCES.map((source) => ({ ...source, activity: source.load() })).filter((s) => s.activity);
}
