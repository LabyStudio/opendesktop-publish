import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig } from '../src/config.js';
import { publish, selectArchive } from '../src/publish.js';
import { createSite, FILE_SERVER } from './mock-site.js';

const dir = mkdtempSync(join(tmpdir(), 'odp-pub-'));
writeFileSync(join(dir, 'demo-1.1.AppImage'), 'appimage-bytes');
writeFileSync(join(dir, 'demo-1.1.tar.gz'), 'tarball');

const base = { 'product-id': 'https://store.kde.org/p/4242/', username: 'me@example.org', password: 'secret' };
const run = (inputs, site = createSite()) => {
  const logs = [];
  const cfg = readConfig((n) => inputs[n] ?? '');
  return publish(cfg, { fetchImpl: site.fetchImpl, log: (m) => logs.push(m), cwd: dir }).then((r) => ({ r, site, logs }));
};
const fieldsOf = (req) => Object.fromEntries((req.body?.entries ?? []).map(([k, v]) => [k, v]));

test('full release: upload, tag, archive, changelog, version', async () => {
  const { r, site } = await run({
    ...base,
    version: '1.1.0',
    files: '*.AppImage',
    'file-description': 'x86_64 AppImage',
    'package-type': 'appimage',
    architecture: 'x86_64',
    'release-channel': 'stable',
    devices: 'desktop',
    'archive-previous': 'matching',
    'archive-pattern': '\\.AppImage$',
    changelog: '- New things',
  });

  assert.deepEqual(r.fileIds, ['100']);
  assert.deepEqual(r.archivedFileIds, ['11', '12']);
  assert.equal(r.previousVersion, '1.0.0');
  assert.equal(r.productUrl, 'https://www.opendesktop.org/p/4242/');

  const writes = site.writes().map((w) => `${w.method} ${w.path}`);
  assert.deepEqual(writes, [
    'POST /api/files/upload',
    'POST /p/4242/addpploadfile/',
    'POST /p/4242/updatepploadfile/',
    'POST /p/4242/updatefiletag/',
    'POST /p/4242/updatefiletag/',
    'POST /p/4242/updatefiletag/',
    'POST /p/4242/updatefiletag/',
    'POST /p/4242/deletepploadfile/',
    'POST /p/4242/deletepploadfile/',
    'POST /p/4242/saveupdateajax',
    'POST /p/4242/edit',
  ]);

  const [upload] = site.requests.filter((q) => q.url === FILE_SERVER);
  assert.equal(upload.body.type, 'multipart');
  const up = fieldsOf(upload);
  assert.equal(up.client_id, 'public-client');
  assert.equal(up.owner_id, '827549');
  assert.equal(up.collection_id, '9001');
  assert.equal(up.method, 'post');
  assert.equal(up.format, 'json');
  assert.deepEqual(up.file, { filename: 'demo-1.1.AppImage', size: 14, text: 'appimage-bytes' });

  const f = site.state.files.find((x) => x.id === '100');
  assert.equal(f.version, '1.1.0');
  assert.equal(f.description, 'x86_64 AppImage');
  assert.deepEqual(f.tags, { 5: ['381'], 6: ['691'], 31: ['4562'], 40: ['508'] });
  assert.deepEqual(site.state.files.filter((x) => x.active === '1').map((x) => x.name), ['notes.txt', 'demo-1.1.AppImage']);
  assert.equal(site.state.updates.at(-1).raw_title, '1.1.0');
  assert.equal(site.state.version, '1.1.0');

  // AJAX calls carry the edit page as referer and the XHR header; the UA is honest.
  for (const w of site.writes().filter((x) => x.path.startsWith('/p/') && !x.path.endsWith('/edit'))) {
    assert.equal(w.headers['X-Requested-With'], 'XMLHttpRequest');
    assert.equal(w.headers.Referer, 'https://www.opendesktop.org/p/4242/edit');
  }
  for (const q of site.requests) assert.match(q.headers['User-Agent'], /^opendesktop-publish-action\//);

  // The password goes only to the sign-in form.
  const withPassword = site.requests.filter((q) => JSON.stringify(q.body ?? '').includes('secret'));
  assert.deepEqual(withPassword.map((q) => q.path), ['/login/']);
});

test('the product form goes back unchanged except for the version', async () => {
  const { site } = await run({ ...base, version: '2.0.0' });
  const save = site.requests.find((q) => q.method === 'POST' && q.path === '/p/4242/edit');
  assert.equal(save.body.type, 'multipart');
  assert.deepEqual(save.body.entries, [
    ['project_id', '4242'],
    ['title', 'Demo "App"'],
    ['project_category_id', '576'],
    ['description', 'Line one\n<b>& two</b>'],
    ['version', '2.0.0'],
    ['source_url', 'https://github.com/example/demo'],
    ['is_original_or_modification', '1'],
    ['license_tag_id', '7'],
    ['cc_by_info', ''],
    ['tagsuser[]', 'kde'],
    ['tagsuser[]', 'wayland'],
    ['image_small', 'abc/logo.png'],
    ['online_picture[1]', 'abc/one.png'],
    ['online_picture[2]', 'abc/two.png'],
    ['MAX_FILE_SIZE', '20971520'],
    ['link_1', ''],
    ['archive_files_download_lock', '0'],
  ]);
});

test('same version: the product form is not sent', async () => {
  const { site, logs } = await run({ ...base, version: '1.0.0' });
  assert.equal(site.writes().length, 0);
  assert.ok(logs.includes('product version already 1.0.0'));
});

test('a rejected product form fails the run', async () => {
  await assert.rejects(run({ ...base, version: '2.0.0' }, createSite({ rejectProductSave: true })), /still shows "1.0.0"/);
});

test('a save that changes other fields fails the run', async () => {
  await assert.rejects(run({ ...base, version: '2.0.0' }, createSite({ saveChangesOtherField: true })), /also changed: title/);
});

test('download link with name, multiple architectures, same-name archive, ocs-incompatible', async () => {
  const site = createSite();
  site.state.files.push({ id: '20', name: 'latest', active: '1' });
  const { r } = await run({
    ...base,
    urls: 'https://github.com/example/demo/releases/latest',
    'link-name': 'latest',
    architecture: 'x86_64, arm64',
    'archive-previous': 'same-name',
    'archive-method': 'ocs-incompatible',
  }, site);
  const link = site.requests.find((q) => q.path === '/file/link/');
  assert.deepEqual(fieldsOf(link), { project_id: '4242', u: 'https://github.com/example/demo/releases/latest', fn: 'latest' });
  const tag = site.requests.find((q) => q.path.endsWith('/updatefiletag/'));
  assert.deepEqual(tag.body.entries, [['file_id', '100'], ['tag_group_id', '6'], ['tag_id[]', '691'], ['tag_id[]', '693']]);
  assert.deepEqual(r.archivedFileIds, ['20']);
  assert.equal(site.state.files.find((x) => x.id === '20').ocs_compatible, '0');
  assert.equal(site.state.files.find((x) => x.id === '20').active, '1');
});

test('existing changelog entry is updated, not duplicated', async () => {
  const { site } = await run({ ...base, 'changelog-title': '1.0.0', changelog: 'rewritten' });
  assert.equal(site.state.updates.length, 1);
  assert.equal(site.state.updates[0].text, 'rewritten');
});

test('dry run signs in and reads, but sends no change', async () => {
  const { r, site, logs } = await run({ ...base, 'dry-run': 'true', version: '1.1.0', files: '*.AppImage', 'package-type': 'appimage', 'archive-previous': 'all', changelog: 'x' });
  assert.equal(site.writes().length, 0);
  assert.deepEqual(r.planned.map((p) => p.step.split(' ')[0]), ['upload', 'register', 'update', 'tag', 'archive', 'archive', 'archive', 'add', 'set']);
  assert.ok(logs.some((l) => l.startsWith('dry run done')));
  assert.equal(site.state.version, '1.0.0');
  assert.equal(r.planned[0].fields.find(([k]) => k === 'file')[1], `@${join(dir, 'demo-1.1.AppImage')}`);
});

test('dry run without credentials sends nothing at all', async () => {
  const { site, logs } = await run({ 'product-id': '4242', 'dry-run': 'true', version: '1.1.0', files: '*.tar.gz' });
  assert.equal(site.requests.length, 0);
  assert.ok(logs.some((l) => l.includes('would upload demo-1.1.tar.gz')));
});

test('wrong password', async () => {
  await assert.rejects(run({ ...base, password: 'nope', version: '2' }), /wrong e-mail\/username or password/);
});

test('missing files fail before signing in', async () => {
  const site = createSite();
  await assert.rejects(run({ ...base, files: '*.deb' }, site), /nothing matches "\*\.deb"/);
  assert.equal(site.requests.length, 0);
});

test('unknown tag fails before anything is uploaded', async () => {
  const site = createSite();
  await assert.rejects(run({ ...base, files: '*.AppImage', devices: 'toaster' }, site), /devices "toaster" is not offered/);
  assert.equal(site.writes().length, 0);
});

test('a product of someone else (404) fails clearly', async () => {
  await assert.rejects(run({ ...base, 'product-id': '1', version: '2' }), /product 1 not found/);
});

test('selectArchive keeps new files', () => {
  const prev = [{ id: '1', name: 'a' }, { id: '2', name: 'b' }];
  assert.deepEqual(selectArchive(prev, { mode: 'all', newNames: new Set(), newIds: new Set(['2']) }).map((f) => f.id), ['1']);
  assert.deepEqual(selectArchive(prev, { mode: 'none', newNames: new Set(), newIds: new Set() }), []);
});
