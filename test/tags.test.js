import test from 'node:test';
import assert from 'node:assert/strict';
import { preResolve, normalizeGroups, resolveTags, splitList } from '../src/tags.js';

const groups = normalizeGroups({ tag_groups: [
  { tag_group_id: '5', group_display_name: 'Packagetype', is_multi_select: '0', tag_list: { 381: 'AppImage', 617: 'Arch', 696: 'Source-Code' } },
  { tag_group_id: '6', group_display_name: 'Architecture', is_multi_select: '1', tag_list: { 691: 'x86_64', 693: 'arm64' } },
  { tag_group_id: '31', group_display_name: 'Release Channel', is_multi_select: '0', tag_list: { 4562: 'stable', 14305: 'beta' } },
] });

test('splits lists on commas and newlines', () => {
  assert.deepEqual(splitList('a, b\nc,,'), ['a', 'b', 'c']);
});

test('known names and numbers resolve offline', () => {
  assert.deepEqual(preResolve('package-type', 'AppImage').map((x) => x.id), [381]);
  assert.deepEqual(preResolve('architecture', 'amd64, aarch64, 999').map((x) => x.id), [691, 693, 999]);
  assert.deepEqual(preResolve('release-channel', 'Beta').map((x) => x.id), [14305]);
  assert.deepEqual(preResolve('package-type', 'Something New').map((x) => x.id), [null]);
});

test('resolves tags to their groups', () => {
  const plan = resolveTags({
    'package-type': preResolve('package-type', 'appimage'),
    architecture: preResolve('architecture', 'x86_64,arm64'),
    'release-channel': preResolve('release-channel', 'stable'),
  }, groups);
  assert.deepEqual(plan.map((p) => [p.groupId, p.multi, p.tagIds]), [['5', false, ['381']], ['6', true, ['691', '693']], ['31', false, ['4562']]]);
});

test('unknown names match the live display names', () => {
  const plan = resolveTags({ 'package-type': preResolve('package-type', 'source code') }, groups);
  assert.deepEqual(plan[0].tagIds, ['696']);
});

test('a tag the category does not offer fails with the offered list', () => {
  assert.throws(() => resolveTags({ devices: preResolve('devices', 'desktop') }, groups), /devices "desktop" is not offered.*Packagetype: AppImage \(381\)/);
});

test('two values for a single-value group fail', () => {
  assert.throws(() => resolveTags({ 'release-channel': preResolve('release-channel', 'stable,beta') }, groups), /takes one value/);
});
