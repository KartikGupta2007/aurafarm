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

// Runs one query on a SQLite file and maps each row. Returns [] when Node has no node:sqlite
// (it ships unflagged from 22.13) or the file is missing or changed.
export function readSqlite(path, sql, mapRow = (row) => row) {
  // Older Node prints an "experimental" warning when node:sqlite loads; it is noise in a CLI.
  const warn = process.emitWarning;
  process.emitWarning = () => {};
  let db;
  try {
    const sqlite = process.getBuiltinModule?.('node:sqlite');
    if (!sqlite) return [];
    db = new sqlite.DatabaseSync(path, { readOnly: true });
    const rows = [];
    // One row at a time: Antigravity rows can be large.
    for (const row of db.prepare(sql).iterate()) rows.push(mapRow(row));
    return rows;
  } catch {
    return [];
  } finally {
    db?.close();
    process.emitWarning = warn;
  }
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
