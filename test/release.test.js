import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classifyAsset, releaseRef, selectAssets } from '../src/release.js';
import { parseEntries } from '../src/entries.js';
import { readConfig } from '../src/config.js';
import { publish, summaryMarkdown } from '../src/publish.js';
import { createSite, FILE_SERVER } from './mock-site.js';

const PAINTJS = [
  'latest-linux.yml', 'latest-mac.yml',
  'paintdotjs-2.5.6-linux-amd64.deb', 'paintdotjs-2.5.6-linux-x86_64.AppImage', 'paintdotjs-2.5.6-linux-x86_64.flatpak',
  'paintdotjs-2.5.6-mac-universal.dmg', 'paintdotjs-2.5.6-mac-universal.dmg.blockmap',
  'paintdotjs-2.5.6-mac-universal.zip', 'paintdotjs-2.5.6-mac-universal.zip.blockmap',
];

const kinds = (c) => c && Object.fromEntries(Object.entries(c.tags).map(([k, v]) => [k, v.map((t) => t.id)]));

test('classifies release assets by name', () => {
  assert.deepEqual(kinds(classifyAsset('paintdotjs-2.5.6-linux-x86_64.AppImage')), { 'package-type': [381], architecture: [691] });
  assert.deepEqual(kinds(classifyAsset('paintdotjs-2.5.6-linux-amd64.deb')), { 'package-type': [614], architecture: [691] });
  assert.deepEqual(kinds(classifyAsset('paintdotjs-2.5.6-linux-x86_64.flatpak')), { 'package-type': [618], architecture: [691] });
  assert.deepEqual(kinds(classifyAsset('plumb-1.0.1-1-x86_64.pkg.tar.zst')), { 'package-type': [617], architecture: [691] });
  assert.deepEqual(kinds(classifyAsset('plumb-1.0.1.tar.gz')), { 'package-type': [696] });
  assert.deepEqual(kinds(classifyAsset('app-1.0-aarch64.rpm')), { 'package-type': [616], architecture: [693] });
  assert.deepEqual(kinds(classifyAsset('app-1.0-linux-arm64.tar.gz')), { architecture: [693] });
  assert.deepEqual(kinds(classifyAsset('my-widget-1.2.plasmoid')), {});
  assert.equal(classifyAsset('plumb-1.0.1.tar.gz').label, 'Source code');
  assert.equal(classifyAsset('paintdotjs-2.5.6-linux-amd64.deb').label, 'Debian/Ubuntu package, x86_64');
  for (const n of ['latest-linux.yml', 'app.dmg', 'app-setup.exe', 'app.AppImage.zsync', 'SHA256SUMS', 'app.tar.gz.sig', 'app-win-x64.zip', 'app-mac-universal.zip', 'README.md', 'app.dmg.blockmap']) {
    assert.equal(classifyAsset(n), null, n);
  }
});

test('which release', () => {
  const dir = mkdtempSync(join(tmpdir(), 'odp-ev-'));
  writeFileSync(join(dir, 'ev.json'), JSON.stringify({ release: { tag_name: 'v3.0.0' } }));
  assert.equal(releaseRef('auto', { GITHUB_EVENT_PATH: join(dir, 'ev.json') }), 'v3.0.0');
  assert.equal(releaseRef('', { GITHUB_REF: 'refs/tags/v2.0.0' }), 'v2.0.0');
  assert.equal(releaseRef('auto', { GITHUB_REF: 'refs/heads/main' }), 'latest');
  assert.equal(releaseRef('v1.0.0', {}), 'v1.0.0');
});

test('selects assets: default filter, globs with options, exclusions', () => {
  const assets = PAINTJS.map((name) => ({ name }));
  assert.deepEqual(selectAssets(assets, { entries: [], excludes: [] }).map((a) => a.asset.name),
    ['paintdotjs-2.5.6-linux-amd64.deb', 'paintdotjs-2.5.6-linux-x86_64.AppImage', 'paintdotjs-2.5.6-linux-x86_64.flatpak']);
  assert.deepEqual(selectAssets(assets, { entries: [], excludes: ['*.flatpak'] }).map((a) => a.asset.name),
    ['paintdotjs-2.5.6-linux-amd64.deb', 'paintdotjs-2.5.6-linux-x86_64.AppImage']);
  const sel = selectAssets(assets, parseEntries('*.AppImage description="Portable"\n*.deb', 'files'));
  assert.deepEqual(sel.map((a) => [a.asset.name, a.options.description]), [['paintdotjs-2.5.6-linux-x86_64.AppImage', 'Portable'], ['paintdotjs-2.5.6-linux-amd64.deb', undefined]]);
  assert.throws(() => selectAssets(assets, parseEntries('*.snap', 'files')), /no asset matches "\*\.snap"/);
});

function fakeGitHub(release) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url, headers: init.headers });
    const u = new URL(url);
    if (u.pathname === '/repos/me/paintjs/releases/latest' || u.pathname === `/repos/me/paintjs/releases/tags/${release.tag_name}`) {
      return new Response(JSON.stringify(release), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    const a = release.assets.find((x) => x.url === url);
    if (a) return new Response(`bytes of ${a.name}`, { status: 200 });
    return new Response('{}', { status: 404 });
  };
  return { fetchImpl, calls };
}

const release = {
  tag_name: 'v2.5.6', draft: false, body: '## What changed\n- Faster brushes',
  assets: PAINTJS.map((name, i) => ({ name, size: `bytes of ${name}`.length, url: `https://api.github.com/repos/me/paintjs/releases/assets/${i}` })),
};

test('publishes a whole GitHub release in one step', async () => {
  const site = createSite();
  site.state.files = [
    { id: '1', name: 'paintdotjs-2.5.5-linux-x86-64.AppImage', size: '5', active: '1' },
    { id: '2', name: 'paintdotjs-2.5.5-linux-amd64.deb', size: '5', active: '1' },
    { id: '3', name: 'latest', size: '1', active: '1', tags: 'link##https%3A%2F%2Fgithub.com%2Fme%2Fpaintjs%2Freleases%2Flatest' },
  ];
  const gh = fakeGitHub(release);
  const cfg = readConfig((n) => ({
    'product-id': '4242', username: 'me@example.org', password: 'secret',
    release: 'latest', repository: 'me/paintjs', 'github-token': 'gh-token',
    'release-channel': 'stable', 'archive-previous': 'replaced',
  })[n] ?? '');
  const logs = [];
  const r = await publish(cfg, { fetchImpl: site.fetchImpl, githubFetch: gh.fetchImpl, log: (m) => logs.push(m), cwd: mkdtempSync(join(tmpdir(), 'odp-rel-')) });

  assert.deepEqual(r.files.map((f) => [f.name, f.action, f.version]), [
    ['paintdotjs-2.5.6-linux-amd64.deb', 'uploaded', '2.5.6'],
    ['paintdotjs-2.5.6-linux-x86_64.AppImage', 'uploaded', '2.5.6'],
    ['paintdotjs-2.5.6-linux-x86_64.flatpak', 'uploaded', '2.5.6'],
  ]);
  // The previous AppImage was renamed by the store (x86-64) and is still matched.
  assert.deepEqual(r.archived.map((f) => f.id), ['1', '2']);
  const deb = site.state.files.find((f) => f.name === 'paintdotjs-2.5.6-linux-amd64.deb');
  assert.deepEqual(deb.fileTags, { 5: ['614'], 6: ['691'], 31: ['4562'] });
  assert.equal(deb.description, 'Debian/Ubuntu package, x86_64');
  assert.equal(site.state.version, '2.5.6');
  assert.equal(site.state.updates.at(-1).raw_title, '2.5.6');
  assert.equal(site.state.updates.at(-1).text, '## What changed\n- Faster brushes');
  const uploaded = site.requests.filter((q) => q.url.startsWith(FILE_SERVER)).map((q) => q.body.entries.find(([k]) => k === 'file')[1]);
  assert.deepEqual(uploaded.map((f) => f.text), ['bytes of paintdotjs-2.5.6-linux-amd64.deb', 'bytes of paintdotjs-2.5.6-linux-x86_64.AppImage', 'bytes of paintdotjs-2.5.6-linux-x86_64.flatpak']);
  const download = gh.calls.find((c) => c.url.endsWith('/assets/2'));
  assert.equal(download.headers.Authorization, 'Bearer gh-token');
  assert.equal(download.headers.Accept, 'application/octet-stream');
  assert.ok(!gh.calls.some((c) => /assets\/(0|1|5|6|7|8)$/.test(c.url)), 'skipped assets are not downloaded');
  assert.ok(logs.some((l) => l.startsWith('not published') && l.includes('paintdotjs-2.5.6-mac-universal.dmg')));
  assert.match(summaryMarkdown(r), /From the GitHub release v2\.5\.6\./);

  // A rerun downloads and uploads nothing.
  const gh2 = fakeGitHub(release);
  const r2 = await publish(cfg, { fetchImpl: site.fetchImpl, githubFetch: gh2.fetchImpl, log: () => {}, cwd: mkdtempSync(join(tmpdir(), 'odp-rel-')) });
  assert.deepEqual(r2.files.map((f) => f.action), ['kept', 'kept', 'kept']);
  assert.equal(gh2.calls.filter((c) => c.url.includes('/assets/')).length, 0);
});

test('detected tags the category lacks are skipped quietly; explicit ones fail', async () => {
  const site = createSite();
  const gh = fakeGitHub({ ...release, assets: [{ name: 'app-1.0-x86_64.snap', size: 3, url: 'https://api.github.com/repos/me/paintjs/releases/assets/9' }] });
  const base = { 'product-id': '4242', username: 'u', password: 'secret', release: 'v2.5.6', repository: 'me/paintjs' };
  const logs = [];
  const r = await publish(readConfig((n) => base[n] ?? ''), { fetchImpl: site.fetchImpl, githubFetch: gh.fetchImpl, log: (m) => logs.push(m), cwd: '.' });
  assert.equal(r.files[0].action, 'uploaded');
  assert.ok(logs.some((l) => /detected package-type "snap" is not offered/.test(l)));
  await assert.rejects(publish(readConfig((n) => ({ ...base, 'package-type': 'snap' })[n] ?? ''), { fetchImpl: createSite().fetchImpl, githubFetch: gh.fetchImpl, log: () => {}, cwd: '.' }), /package-type "snap" is not offered/);
});

test('dry run with a release downloads nothing', async () => {
  const site = createSite();
  const gh = fakeGitHub(release);
  const cfg = readConfig((n) => ({ 'product-id': '4242', username: 'u', password: 'secret', 'dry-run': 'true', release: 'latest', repository: 'me/paintjs' })[n] ?? '');
  const r = await publish(cfg, { fetchImpl: site.fetchImpl, githubFetch: gh.fetchImpl, log: () => {}, cwd: '.' });
  assert.equal(site.writes().length, 0);
  assert.equal(gh.calls.filter((c) => c.url.includes('/assets/')).length, 0);
  assert.equal(r.planned.filter((p) => p.step.startsWith('upload')).length, 3);
});

test('a missing release fails clearly', async () => {
  const gh = fakeGitHub(release);
  const cfg = readConfig((n) => ({ 'product-id': '4242', username: 'u', password: 'secret', release: 'v9.9.9', repository: 'me/paintjs' })[n] ?? '');
  await assert.rejects(publish(cfg, { fetchImpl: createSite().fetchImpl, githubFetch: gh.fetchImpl, log: () => {}, cwd: '.' }), /me\/paintjs has no release v9\.9\.9/);
});
