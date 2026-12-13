import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig, parseProductId } from '../src/config.js';

const cfg = (inputs) => readConfig((n) => inputs[n] ?? '');
const base = { 'product-id': '2384175', username: 'u', password: 'p' };

test('product id from a number or a URL', () => {
  assert.equal(parseProductId('2384175'), '2384175');
  assert.equal(parseProductId('https://store.kde.org/p/2384175/'), '2384175');
  assert.equal(parseProductId('https://www.pling.com/p/2384176/edit'), '2384176');
  assert.throws(() => parseProductId('kapture'), /product-id/);
});

test('defaults', () => {
  const c = cfg({ ...base, version: 'v1.2.3', files: 'dist/*.AppImage\n# comment\n\nother.zip' });
  assert.equal(c.baseUrl, 'https://www.opendesktop.org');
  assert.equal(c.version, '1.2.3');
  assert.deepEqual(c.fileEntries.map((e) => e.pattern), ['dist/*.AppImage', 'other.zip']);
  assert.equal(c.fileEntries[0].version, '1.2.3');
  assert.equal(c.skipExisting, true);
  assert.equal(c.archivePrevious, 'none');
  assert.equal(c.archiveMethod, 'delete');
  assert.equal(c.dryRun, false);
  assert.equal(c.fileEntries[0].ocsCompatible, null);
  assert.match(c.userAgent, /^opendesktop-publish-action\//);
});

test('credentials are required unless dry-run', () => {
  assert.throws(() => cfg({ 'product-id': '1', version: '1' }), /username and password are required/);
  assert.equal(cfg({ 'product-id': '1', version: '1', 'dry-run': 'true' }).dryRun, true);
});

test('nothing to do', () => {
  assert.throws(() => cfg(base), /nothing to do/);
});

test('file options need new files', () => {
  assert.throws(() => cfg({ ...base, version: '1', 'package-type': 'appimage' }), /apply to new files/);
});

test('urls are validated', () => {
  assert.throws(() => cfg({ ...base, urls: 'ftp://x/y' }), /not an http/);
  assert.deepEqual(cfg({ ...base, urls: 'https://github.com/a/b/releases/latest' }).linkEntries.map((e) => e.url), ['https://github.com/a/b/releases/latest']);
  assert.throws(() => cfg({ ...base, urls: 'https://a/1\nhttps://a/2', 'link-name': 'x' }), /exactly one/);
  assert.equal(cfg({ ...base, urls: 'https://a/1', 'link-name': 'x' }).linkEntries[0].name, 'x');
});

test('archive options', () => {
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'true' }), /none, replaced, same-name, matching, all/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'replaced' }), /needs files or urls/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'all', 'archive-pattern': 'x' }), /only used with/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'matching' }), /archive-pattern/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'matching', 'archive-pattern': '(' }), /regular expression/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-previous': 'same-name' }), /needs files or urls/);
  assert.throws(() => cfg({ ...base, version: '1', 'archive-method': 'burn' }), /archive-method/);
  assert.ok(cfg({ ...base, version: '1', 'archive-previous': 'matching', 'archive-pattern': '\\.AppImage$' }).archivePattern.test('a.AppImage'));
});

test('changelog from text or file; title defaults to version', () => {
  assert.equal(cfg({ ...base, version: '2.0', changelog: ' Fixes ' }).changelogTitle, '2.0');
  const dir = mkdtempSync(join(tmpdir(), 'odp-cfg-'));
  writeFileSync(join(dir, 'notes.md'), '- one\n- two\n');
  const c = cfg({ ...base, version: '2.0', 'changelog-file': join(dir, 'notes.md') });
  assert.equal(c.changelogText, '- one\n- two');
  assert.throws(() => cfg({ ...base, changelog: 'x' }), /changelog-title or version/);
  assert.throws(() => cfg({ ...base, version: '1', changelog: 'x', 'changelog-file': join(dir, 'notes.md') }), /not both/);
});

test('long file descriptions and browser user agents are refused', () => {
  assert.throws(() => cfg({ ...base, urls: 'https://a/b', 'file-description': 'x'.repeat(141) }), /140/);
  assert.throws(() => cfg({ ...base, version: '1', 'user-agent': 'Mozilla/5.0 Chrome' }), /must name the tool/);
});

test('per-line options override the step-wide inputs', () => {
  const c = cfg({
    ...base,
    version: '2.0',
    'package-type': 'appimage',
    architecture: 'x86_64',
    'file-description': 'default',
    files: 'dist/*.AppImage\ndist/*.deb package-type=debian description="Debian and Ubuntu" version=2.0-1\n!dist/*debug*',
    urls: 'https://x.org/a.tar.gz name=src.tar.gz package-type=source ocs-compatible=false',
  });
  const [ai, deb] = c.fileEntries;
  assert.deepEqual([ai.tags['package-type'][0].id, ai.tags.architecture[0].id, ai.description, ai.version], [381, 691, 'default', '2.0']);
  assert.deepEqual([deb.tags['package-type'][0].id, deb.tags.architecture[0].id, deb.description, deb.version], [614, 691, 'Debian and Ubuntu', '2.0-1']);
  assert.deepEqual(c.excludes, ['dist/*debug*']);
  const [link] = c.linkEntries;
  assert.deepEqual([link.name, link.tags['package-type'][0].id, link.ocsCompatible], ['src.tar.gz', 696, false]);
});

test('bad line options', () => {
  assert.throws(() => cfg({ ...base, files: 'a.zip colour=red' }), /unknown option "colour"/);
  assert.throws(() => cfg({ ...base, files: 'a.zip appimage' }), /expected key=value/);
  assert.throws(() => cfg({ ...base, files: 'a.zip description="open' }), /unclosed quote/);
  assert.throws(() => cfg({ ...base, files: '!a.zip' }), /only exclusions/);
  assert.throws(() => cfg({ ...base, files: 'a.zip ocs-compatible=maybe' }), /true or false/);
});
