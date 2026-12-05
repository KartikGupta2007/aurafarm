import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseSelection } from '../src/picker.js';

const bin = fileURLToPath(new URL('../bin/aurafarm.js', import.meta.url));

// A fake home folder, so the CLI never reads the real ~/.claude or ~/.codex.
function fakeHome(files) {
  const home = mkdtempSync(join(tmpdir(), 'aurafarm-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(home, path, '..'), { recursive: true });
    writeFileSync(join(home, path), body);
  }
  return { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: '', CODEX_HOME: '', NO_COLOR: '1' };
}

const get = (url, host) =>
  new Promise((resolve, reject) => {
    const req = request(url, { headers: host ? { host } : {} }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject).end();
  });

// Starts the CLI, waits for it to print its URL, runs `check`, then stops the server.
async function withServer(env, check) {
  const child = spawn(process.execPath, [bin, '2026', '--no-open'], { env });
  try {
    const url = await new Promise((resolve, reject) => {
      let out = '';
      child.stdout.on('data', (chunk) => {
        out += chunk;
        const match = out.match(/http:\/\/127\.0\.0\.1:\d+\//);
        if (match) resolve(match[0]);
      });
      child.on('exit', (code) => reject(new Error(`exited with ${code}: ${out}`)));
    });
    await check(url);
  } finally {
    child.kill();
  }
}

const line = (o) => JSON.stringify(o);
const ts = new Date(2026, 0, 5, 10).getTime();

test('serves a self-contained page with no folder names in it', async () => {
  const env = fakeHome({
    '.claude/history.jsonl': [line({ display: 'hello', timestamp: ts, project: '/x/</script><script>alert(1)</script>' }), 'not json'].join('\n'),
    '.codex/history.jsonl': line({ session_id: 's1', ts: ts / 1000, text: 'fix it' }),
  });
  await withServer(env, async (url) => {
    const res = await get(url);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.equal(res.body.match(/<\/script>/g).length, 1, 'data cannot close the script tag');
    assert.ok(!res.body.includes('alert(1)'), 'folder names stay out of the page');
    assert.ok(!res.body.includes('/*__WRAP__*/'), 'placeholder was replaced');
    assert.match(res.body, /"tools":\[\{"id":"claude".*\{"id":"codex"/, 'both tools are in the data');
  });
});

test('refuses requests that do not come from localhost', async () => {
  const env = fakeHome({ '.claude/history.jsonl': line({ display: 'hello', timestamp: ts, project: '/x' }) });
  await withServer(env, async (url) => {
    assert.equal((await get(url, 'evil.example')).status, 403);
    assert.equal((await get(url + 'secrets')).status, 404);
  });
});

test('exits 1 with a hint when there is no data', () => {
  const { status, stderr } = spawnSync(process.execPath, [bin, '2026'], { env: fakeHome({}), encoding: 'utf8' });
  assert.equal(status, 1);
  assert.match(stderr, /No AI coding activity for 2026/);
});

test('--help prints usage and exits 0', () => {
  const { status, stdout } = spawnSync(process.execPath, [bin, '--help'], { encoding: 'utf8' });
  assert.equal(status, 0);
  assert.match(stdout, /Usage/);
});

test('parseSelection understands numbers, "all" and Enter', () => {
  assert.deepEqual(parseSelection('', 3), [0, 1, 2]);
  assert.deepEqual(parseSelection(' A ', 3), [0, 1, 2]);
  assert.deepEqual(parseSelection('3, 1 3', 3), [0, 2]);
  assert.equal(parseSelection('4', 3), null);
  assert.equal(parseSelection('two', 3), null);
});
