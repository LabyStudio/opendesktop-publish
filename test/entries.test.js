import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, parseEntries } from '../src/entries.js';

test('tokenize', () => {
  assert.deepEqual(tokenize('a  b=c   d="e f" \'g h\''), ['a', 'b=c', 'd=e f', 'g h']);
  assert.deepEqual(tokenize('x description="say \\"hi\\""'), ['x', 'description=say "hi"']);
  assert.deepEqual(tokenize('x d=""'), ['x', 'd=']);
  assert.deepEqual(tokenize('"my file.zip" name=a'), ['my file.zip', 'name=a']);
});

test('parseEntries skips comments and blank lines', () => {
  const { entries, excludes } = parseEntries('# c\n\n a.zip \n!b.zip\n', 'files');
  assert.deepEqual(entries.map((e) => e.target), ['a.zip']);
  assert.deepEqual(excludes, ['b.zip']);
});
