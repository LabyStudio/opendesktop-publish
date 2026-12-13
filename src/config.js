// Turns the action inputs into a validated config. Pure: no I/O except
// reading a changelog file, so it is easy to test.

import { readFileSync } from 'node:fs';
import { TAG_INPUTS, preResolve, splitList } from './tags.js';

export const ARCHIVE_MODES = ['none', 'all', 'same-name', 'matching'];
export const ARCHIVE_METHODS = ['delete', 'ocs-incompatible'];

export class ConfigError extends Error {
  constructor(message) { super(message); this.name = 'ConfigError'; }
}

export function parseBool(value, name, fallback = false) {
  if (value == null || String(value).trim() === '') return fallback;
  const v = String(value).trim().toLowerCase();
  if (['true', 'yes', '1', 'on'].includes(v)) return true;
  if (['false', 'no', '0', 'off'].includes(v)) return false;
  throw new ConfigError(`${name} must be true or false, got "${value}"`);
}

/** Accepts 2384175, "2384175" or a product URL such as https://store.kde.org/p/2384175/. */
export function parseProductId(value) {
  const s = String(value ?? '').trim();
  const m = s.match(/^(\d+)$/) || s.match(/\/p\/(\d+)/);
  if (!m) throw new ConfigError(`product-id must be a number or a product URL, got "${s}"`);
  return m[1];
}

function lines(value) {
  return String(value ?? '').split('\n').map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
}

/**
 * @param {(name: string) => string} input reads an input by its action.yml name
 */
export function readConfig(input) {
  const get = (n) => (input(n) ?? '').toString();
  const productId = parseProductId(get('product-id'));
  const username = get('username').trim();
  const password = get('password');
  const dryRun = parseBool(get('dry-run'), 'dry-run');
  if (!dryRun && (!username || !password)) {
    throw new ConfigError('username and password are required (pass them from repository secrets), unless dry-run is true');
  }

  let baseUrl = get('base-url').trim() || 'https://www.opendesktop.org';
  try { baseUrl = new URL(baseUrl).origin; } catch { throw new ConfigError(`base-url is not a URL: "${baseUrl}"`); }

  const version = get('version').trim() || null;
  const files = lines(get('files'));
  const urls = lines(get('urls'));
  for (const u of urls) {
    let ok = false;
    try { ok = ['http:', 'https:'].includes(new URL(u).protocol); } catch { /* not a URL */ }
    if (!ok) throw new ConfigError(`urls: not an http(s) URL: "${u}"`);
  }
  const linkName = get('link-name').trim() || null;
  if (linkName && urls.length !== 1) throw new ConfigError('link-name needs exactly one entry in urls');

  const fileVersion = get('file-version').trim() || version;
  const fileDescription = get('file-description').trim() || null;
  if (fileDescription && fileDescription.length > 140) {
    throw new ConfigError(`file-description is ${fileDescription.length} characters; the site keeps at most 140`);
  }
  const ocsRaw = get('ocs-compatible').trim();
  const ocsCompatible = ocsRaw === '' ? null : parseBool(ocsRaw, 'ocs-compatible');

  const tags = {};
  for (const kind of TAG_INPUTS) {
    const wanted = preResolve(kind, get(kind));
    if (wanted.length) tags[kind] = wanted;
  }

  const archivePrevious = (get('archive-previous').trim() || 'none').toLowerCase();
  if (archivePrevious === 'true') throw new ConfigError('archive-previous takes none, all, same-name or matching (not true)');
  if (!ARCHIVE_MODES.includes(archivePrevious)) throw new ConfigError(`archive-previous must be one of ${ARCHIVE_MODES.join(', ')}, got "${archivePrevious}"`);
  const patternRaw = get('archive-pattern').trim();
  let archivePattern = null;
  if (archivePrevious === 'matching') {
    if (!patternRaw) throw new ConfigError('archive-previous: matching needs archive-pattern (a regular expression for file names)');
    try { archivePattern = new RegExp(patternRaw); } catch (e) { throw new ConfigError(`archive-pattern is not a valid regular expression: ${e.message}`); }
  }
  const archiveMethod = (get('archive-method').trim() || 'delete').toLowerCase();
  if (!ARCHIVE_METHODS.includes(archiveMethod)) throw new ConfigError(`archive-method must be one of ${ARCHIVE_METHODS.join(', ')}, got "${archiveMethod}"`);

  let changelogText = get('changelog');
  const changelogFile = get('changelog-file').trim();
  if (changelogFile) {
    if (changelogText.trim()) throw new ConfigError('set changelog or changelog-file, not both');
    try { changelogText = readFileSync(changelogFile, 'utf8'); } catch (e) { throw new ConfigError(`changelog-file: ${e.message}`); }
  }
  changelogText = changelogText.trim() || null;
  const changelogTitle = get('changelog-title').trim() || version;
  if (changelogText && !changelogTitle) throw new ConfigError('changelog needs changelog-title or version');

  const hasNewFiles = files.length > 0 || urls.length > 0;
  if (!hasNewFiles && (Object.keys(tags).length || fileDescription || (get('file-version').trim()))) {
    throw new ConfigError('file-version, file-description and the tag inputs apply to new files: set files or urls');
  }
  if (!hasNewFiles && !version && !changelogText && archivePrevious === 'none') {
    throw new ConfigError('nothing to do: set version, files, urls, changelog or archive-previous');
  }
  if (!hasNewFiles && archivePrevious === 'same-name') throw new ConfigError('archive-previous: same-name needs files or urls');

  const userAgent = get('user-agent').trim() || 'opendesktop-publish-action/1 (+https://github.com/LabyStudio/opendesktop-publish)';
  if (/mozilla|chrome|safari|curl\//i.test(userAgent)) {
    throw new ConfigError('user-agent must name this tool honestly; browser and curl agents are challenged or blocked by the site');
  }

  return {
    productId, username, password, dryRun, baseUrl, userAgent,
    version, files, urls, linkName, fileVersion, fileDescription, ocsCompatible, tags,
    archivePrevious, archivePattern, archiveMethod,
    changelogTitle: changelogText ? changelogTitle : null, changelogText,
  };
}

export { splitList };
