// The publishing run: sign in, add the new files, tag them, archive the old
// ones, write the changelog, set the product version. New files go up before
// anything is archived, so the product is never left without a download.

import { basename, relative } from 'node:path';
import { statSync } from 'node:fs';
import { OpenDesktop, PublishError } from './opendesktop.js';
import { Session } from './session.js';
import { expand, globToRegExp } from './glob.js';
import { normalizeGroups, resolveTags } from './tags.js';

/** A file name with its version numbers blanked: app-2.5.5-x86_64.AppImage -> app-#-x#_#.AppImage. */
export function nameWithoutVersion(name) {
  return String(name ?? '').replace(/v?\d+(?:[._]\d+)*/gi, '#');
}

/** Picks the previous files to archive. */
export function selectArchive(previous, { mode, pattern, newNames, keepIds }) {
  const candidates = previous.filter((f) => !keepIds.has(String(f.id)));
  switch (mode) {
    case 'all': return candidates;
    case 'same-name': return candidates.filter((f) => newNames.includes(f.name));
    case 'replaced': {
      const wanted = new Set(newNames.map(nameWithoutVersion));
      return candidates.filter((f) => wanted.has(nameWithoutVersion(f.name)));
    }
    case 'matching': return candidates.filter((f) => pattern.test(f.name ?? ''));
    default: return [];
  }
}

/** Expands the file entries into concrete files with their options. */
export function resolveFiles(entries, excludes, cwd) {
  const excludeRes = excludes.map((x) => {
    const re = globToRegExp(x.replace(/\\/g, '/').replace(/^\.\//, ''));
    return (rel) => re.test(rel) || (!x.includes('/') && re.test(rel.split('/').pop()));
  });
  const out = [];
  const seen = new Map();
  for (const e of entries) {
    const hits = expand(e.pattern, cwd).filter((p) => {
      const rel = relative(cwd, p).split('\\').join('/');
      return !excludeRes.some((test) => test(rel));
    });
    if (!hits.length) throw new PublishError(`files: nothing matches "${e.pattern}"`);
    for (const path of hits) {
      if (seen.has(path)) {
        if (seen.get(path) === e.pattern) continue;
        throw new PublishError(`files: ${relative(cwd, path)} matches both "${seen.get(path)}" and "${e.pattern}"; exclude it from one of them`);
      }
      seen.set(path, e.pattern);
      const size = statSync(path).size;
      if (hits.length > 1 && e.name) throw new PublishError(`files: name=${e.name} is set on "${e.pattern}", which matches ${hits.length} files`);
      out.push({ ...e, path, size, name: e.name || basename(path) });
    }
  }
  const names = new Map();
  for (const f of out) {
    if (names.has(f.name)) throw new PublishError(`files: two files would be named ${f.name} (${relative(cwd, names.get(f.name))}, ${relative(cwd, f.path)})`);
    names.set(f.name, f.path);
  }
  return out;
}

const describeTags = (tags) => Object.entries(tags).map(([k, w]) => `${k}=${w.map((x) => x.id ?? x.wanted).join(',')}`).join(' ');

function isSameLink(file, url) {
  const t = String(file.tags ?? '');
  return t.includes(`link##${encodeURIComponent(url)}`) || t.includes(`link##${url}`);
}

/**
 * @param {ReturnType<import('./config.js').readConfig>} cfg
 * @param {object} [o]
 * @param {typeof fetch} [o.fetchImpl]
 * @param {(msg: string) => void} [o.log]
 * @param {(msg: string) => void} [o.warn]
 * @param {string} [o.cwd]
 */
export async function publish(cfg, { fetchImpl, log = console.log, warn = (m) => log(`warning: ${m}`), cwd = process.cwd() } = {}) {
  const result = {
    productUrl: `${cfg.baseUrl}/p/${cfg.productId}/`,
    title: null, dryRun: cfg.dryRun, offline: false,
    files: [], archived: [], changelog: null,
    previousVersion: null, version: null, planned: [],
  };

  const files = resolveFiles(cfg.fileEntries, cfg.excludes, cwd);
  for (const f of files) log(`file: ${relative(cwd, f.path)} (${f.size} bytes)${f.name !== basename(f.path) ? ` as ${f.name}` : ''}${Object.keys(f.tags).length ? `  ${describeTags(f.tags)}` : ''}`);
  for (const l of cfg.linkEntries) log(`link: ${l.url}${Object.keys(l.tags).length ? `  ${describeTags(l.tags)}` : ''}`);

  if (cfg.dryRun && (!cfg.username || !cfg.password)) {
    result.offline = true;
    log('dry run without credentials: the inputs are valid; nothing was sent to the site');
    if (cfg.archivePrevious !== 'none') log(`would archive previous files: ${cfg.archivePrevious} (${cfg.archiveMethod})`);
    if (cfg.changelogText) log(`would save the changelog entry "${cfg.changelogTitle}"`);
    if (cfg.version) log(`would set the product version to ${cfg.version}`);
    return result;
  }

  const session = new Session({ userAgent: cfg.userAgent, fetchImpl, log });
  const od = new OpenDesktop({ session, baseUrl: cfg.baseUrl, productId: cfg.productId, dryRun: cfg.dryRun, log });

  log(`signing in to ${cfg.baseUrl}`);
  await od.login(cfg.username, cfg.password);
  const ctx = await od.openProduct();
  result.title = ctx.title;
  result.previousVersion = ctx.version;
  log(`product ${cfg.productId}: "${ctx.title ?? '?'}", version ${ctx.version || '(none)'}`);

  const previous = await od.listFiles();
  log(`files on the product: ${previous.length ? previous.map((f) => `${f.name} (${f.id})`).join(', ') : 'none'}`);

  // Resolve every tag before anything is uploaded, so a typo fails early.
  const items = [...files.map((f) => ({ kind: 'file', ...f })), ...cfg.linkEntries.map((l) => ({ kind: 'link', ...l }))];
  if (items.some((i) => Object.keys(i.tags).length)) {
    const groups = normalizeGroups(await od.tagGroups());
    if (groups.length === 0) {
      // Some categories (for example KDE Store's Plasma widgets) have no file tags.
      warn('this product\'s category has no file tags (package type, architecture, ...): the tag options are ignored');
    } else {
      for (const i of items) i.tagPlan = resolveTags(i.tags, groups);
    }
  }

  const kept = new Set();
  for (const i of items) {
    const existing = cfg.skipExisting && previous.find((f) => (i.kind === 'file'
      ? f.name === i.name && String(f.size) === String(i.size)
      : (i.name ? f.name === i.name : true) && isSameLink(f, i.url)));
    let file;
    let action;
    if (existing) {
      file = existing;
      action = 'kept';
      kept.add(String(existing.id));
      log(`${i.name ?? i.url} is already on the product (${existing.id}): not uploaded again`);
    } else if (i.kind === 'file') {
      log(`uploading ${i.name}`);
      file = await od.uploadFile(i.path, i.name);
      action = 'uploaded';
    } else {
      log(`adding the link ${i.url}`);
      file = await od.addLink(i.url, { filename: i.name ?? undefined, description: i.description ?? undefined });
      action = 'linked';
    }
    await od.updateFile(file.id, { version: i.version ?? undefined, description: i.description ?? undefined, ocsCompatible: i.ocsCompatible ?? undefined });
    for (const t of i.tagPlan ?? []) await od.setFileTags(file.id, t.groupId, t.tagIds, t.multi);
    result.files.push({
      id: String(file.id), name: file.name ?? i.name ?? i.url, action,
      version: i.version, tags: (i.tagPlan ?? []).map((t) => `${t.groupName}: ${t.tagNames.join(', ')}`),
    });
  }

  const toArchive = selectArchive(previous, {
    mode: cfg.archivePrevious,
    pattern: cfg.archivePattern,
    newNames: result.files.map((f) => f.name),
    keepIds: new Set([...kept, ...result.files.map((f) => f.id)]),
  });
  for (const f of toArchive) {
    log(`archiving ${f.name} (${f.id})`);
    await od.archiveFile(f.id, cfg.archiveMethod);
    result.archived.push({ id: String(f.id), name: f.name });
  }

  if (cfg.changelogText) {
    const how = await od.saveChangelog(cfg.changelogTitle, cfg.changelogText);
    result.changelog = { title: cfg.changelogTitle, how };
    log(`changelog entry "${cfg.changelogTitle}" ${cfg.dryRun ? `would be ${how}` : how}`);
  }

  if (cfg.version) {
    const r = await od.setProductVersion(cfg.version);
    result.version = { from: r.previous, to: cfg.version, changed: r.changed };
    log(r.changed ? `product version ${r.previous || '(none)'} -> ${cfg.version}${cfg.dryRun ? ' (dry run: not saved)' : ''}` : `product version already ${cfg.version}`);
  }

  result.planned = od.planned;
  log(cfg.dryRun ? `dry run done: ${od.planned.length} change(s) not sent` : `published: ${result.productUrl}`);
  return result;
}

/** Markdown for $GITHUB_STEP_SUMMARY. */
export function summaryMarkdown(r) {
  const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const lines = [`### ${r.dryRun ? 'Dry run: ' : ''}[${esc(r.title ?? `Product ${r.productUrl}`)}](${r.productUrl})`, ''];
  if (r.offline) { lines.push('Inputs checked; nothing was sent (dry run without credentials).'); return lines.join('\n') + '\n'; }
  if (r.files.length) {
    lines.push('| File | | Version | Tags |', '|---|---|---|---|');
    for (const f of r.files) lines.push(`| ${esc(f.name)} | ${f.action} | ${esc(f.version ?? '')} | ${esc(f.tags.join('; '))} |`);
    lines.push('');
  }
  if (r.archived.length) lines.push(`Archived: ${r.archived.map((f) => esc(f.name)).join(', ')}`, '');
  if (r.changelog) lines.push(`Changelog entry "${esc(r.changelog.title)}" ${r.changelog.how}.`, '');
  if (r.version) lines.push(r.version.changed ? `Version ${esc(r.version.from || '(none)')} → ${esc(r.version.to)}.` : `Version already ${esc(r.version.to)}.`, '');
  if (r.dryRun) lines.push(`${r.planned.length} change(s) not sent (dry run).`, '');
  return lines.join('\n') + '\n';
}
