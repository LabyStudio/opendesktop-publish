import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const main = new URL('../src/main.js', import.meta.url).pathname;

function runMain(inputs) {
  const dir = mkdtempSync(join(tmpdir(), 'odp-main-'));
  writeFileSync(join(dir, 'app.plasmoid'), 'zip');
  const out = join(dir, 'out');
  writeFileSync(out, '');
  const env = { PATH: process.env.PATH, GITHUB_OUTPUT: out, GITHUB_ACTIONS: 'true' };
  for (const [k, v] of Object.entries(inputs)) env[`INPUT_${k.toUpperCase()}`] = v;
  const p = spawnSync(process.execPath, [main], { cwd: dir, env, encoding: 'utf8' });
  return { ...p, outputs: readFileSync(out, 'utf8') };
}

test('dry run without credentials: offline check and outputs', () => {
  const p = runMain({ 'product-id': '2384175', 'dry-run': 'true', version: '1.0.2', files: '*.plasmoid' });
  assert.equal(p.status, 0, p.stdout + p.stderr);
  assert.match(p.stdout, /would upload app\.plasmoid/);
  assert.match(p.outputs, /product-url<<ghadelim_[^\n]+\nhttps:\/\/www\.opendesktop\.org\/p\/2384175\/\n/);
  assert.match(p.outputs, /file-ids<<ghadelim_[^\n]+\n\[\]\n/);
});

test('bad input: error annotation and exit code 1', () => {
  const p = runMain({ 'product-id': 'nope', 'dry-run': 'true' });
  assert.equal(p.status, 1);
  assert.match(p.stdout, /::error title=opendesktop-publish::product-id must be a number/);
});

test('the password is masked in the log', () => {
  const p = runMain({ 'product-id': '1', password: 'hunter2', 'dry-run': 'true', version: '1' });
  assert.match(p.stdout, /::add-mask::hunter2/);
});
