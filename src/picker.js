import { createInterface } from 'node:readline/promises';

// Turns what the user typed into 0-based indexes. Empty or "a"/"all" picks everything.
// Returns null when the input names something that is not on the list.
export function parseSelection(input, count) {
  const text = input.trim().toLowerCase();
  if (text === '' || text === 'a' || text === 'all') return [...Array(count).keys()];
  const picks = text.split(/[\s,]+/).map(Number);
  if (picks.some((p) => !Number.isInteger(p) || p < 1 || p > count)) return null;
  return [...new Set(picks)].sort((a, b) => a - b).map((p) => p - 1);
}

// Asks which detected tools to include. Skips the question when there is nothing to choose
// or no one to ask (piped input, CI).
export async function pickSources(found, describe) {
  if (found.length < 2 || !process.stdin.isTTY) return found;

  console.log('  Found these on your machine:\n');
  found.forEach((source, i) => console.log(`   ${i + 1}  ${describe(source)}`));
  console.log('   a  All of them\n');

  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const picks = parseSelection(await rl.question('  Which ones? Type numbers like 1,3 or press Enter for all: '), found.length);
      if (picks) return picks.map((i) => found[i]);
      console.log(`  Pick numbers from 1 to ${found.length}, separated by commas.`);
    }
  } finally {
    rl.close();
  }
}
