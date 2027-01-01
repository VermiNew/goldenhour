/*
  `npm run check`: the fast checks that run before every commit.
  - every .mjs file under scripts/ and tools/ parses,
  - the game, the server and the tests type-check.
*/
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['scripts', 'tools', 'vite.config.js'];
const files = [];

function collect(path) {
  const st = statSync(path);
  if (st.isDirectory()) {
    for (const entry of readdirSync(path)) collect(join(path, entry));
  } else if (/\.m?js$/.test(path)) {
    files.push(path);
  }
}

for (const root of roots) collect(root);

let failed = false;
for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    failed = true;
    console.error(`✗ ${file}\n${res.stderr || res.stdout}`);
  }
}
console.log(`✓ ${files.length} script files parse`);

const tscPath = join('node_modules', 'typescript', 'bin', 'tsc');
for (const [label, args] of [
  ['TypeScript (game)', ['--noEmit']],
  ['TypeScript (server)', ['-p', 'tsconfig.server.json', '--noEmit']],
  ['TypeScript (tests)', ['-p', 'tsconfig.tests.json', '--noEmit']],
]) {
  const res = spawnSync(process.execPath, [tscPath, ...args], { encoding: 'utf8' });
  if (res.status !== 0) {
    failed = true;
    console.error(`✗ ${label}\n${res.stdout}${res.stderr}`);
  } else {
    console.log(`✓ ${label}`);
  }
}

process.exit(failed ? 1 : 0);
