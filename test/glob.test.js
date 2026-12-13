import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { expand, globToRegExp } from '../src/glob.js';

const dir = mkdtempSync(join(tmpdir(), 'odp-glob-'));
for (const f of ['dist/a-1.0-x86_64.AppImage', 'dist/a-1.0-arm64.AppImage', 'dist/sub/b.tar.gz', 'c.plasmoid']) {
  mkdirSync(join(dir, f, '..'), { recursive: true });
  writeFileSync(join(dir, f), 'x');
}
const rel = (list) => list.map((p) => relative(dir, p).split('\\').join('/'));

test('glob patterns', () => {
  assert.deepEqual(rel(expand('dist/*.AppImage', dir)), ['dist/a-1.0-arm64.AppImage', 'dist/a-1.0-x86_64.AppImage']);
  assert.deepEqual(rel(expand('dist/**/*.tar.gz', dir)), ['dist/sub/b.tar.gz']);
  assert.deepEqual(rel(expand('**/*.plasmoid', dir)), ['c.plasmoid']);
  assert.deepEqual(rel(expand('c.plasmoid', dir)), ['c.plasmoid']);
  assert.deepEqual(expand('missing/*.zip', dir), []);
  assert.deepEqual(expand('nope.txt', dir), []);
});

test('glob to regexp', () => {
  assert.ok(globToRegExp('a?[0-9].*').test('ab1.x'));
  assert.ok(!globToRegExp('*.txt').test('a/b.txt'));
  assert.ok(globToRegExp('**/b.txt').test('b.txt'));
});
