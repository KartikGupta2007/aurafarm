// Forgiving file readers. Tools change their formats without notice, so a bad file or line
// is skipped instead of crashing the whole wrap.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function readJsonLines(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return [];
  }
  const rows = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      rows.push(JSON.parse(line));
    } catch {
      // skip a half-written or corrupt line
    }
  }
  return rows;
}

// Recursively lists files whose name matches `pattern`, with their modified time.
export function listFiles(dir, pattern) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listFiles(path, pattern);
    if (!pattern.test(entry.name)) return [];
    try {
      return [{ path, mtime: statSync(path).mtimeMs }];
    } catch {
      return [];
    }
  });
}

export const dayKey = (time) => {
  const d = new Date(time);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
