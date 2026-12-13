// The publishing run: sign in, add the new files, tag them, archive the old
// ones, write the changelog, set the product version. New files go up before
// anything is archived, so the product is never left without a download.

import { basename } from 'node:path';
import { statSync } from 'node:fs';
import { OpenDesktop, PublishError } from './opendesktop.js';
import { Session } from './session.js';
import { expand } from './glob.js';
import { normalizeGroups, resolveTags } from './tags.js';

/** Picks the previous files to archive. */
export function selectArchive(previous, { mode, pattern, newNames, newIds }) {
  const candidates = previous.filter((f) => !newIds.has(String(f.id)));
  switch (mode) {
    case 'all': return candidates;
    case 'same-name': return candidates.filter((f) => newNames.has(f.name));
    case 'matching': return candidates.filter((f) => pattern.test(f.name ?? ''));
    default: return [];
  }
}

export function resolveFiles(patterns, cwd) {
  const out = [];
  for (const p of patterns) {
    const hits = expand(p, cwd);
    if (!hits.length) throw new PublishError(`files: nothing matches "${p}"`);
    for (const h of hits) if (!out.includes(h)) out.push(h);
  }
  return out;
}

/**
 * @param {ReturnType<import('./config.js').readConfig>} cfg
 * @param {object} [o]
 * @param {typeof fetch} [o.fetchImpl]
 * @param {(msg: string) => void} [o.log]
 * @param {string} [o.cwd]
 */
export async function publish(cfg, { fetchImpl, log = console.log, cwd = process.cwd() } = {}) {
  const result = { productUrl: `${cfg.baseUrl}/p/${cfg.productId}/`, fileIds: [], archivedFileIds: [], previousVersion: null, planned: [] };

  const paths = resolveFiles(cfg.files, cwd);
  for (const p of paths) log(`file: ${basename(p)} (${statSync(p).size} bytes)`);

  const session = new Session({ userAgent: cfg.userAgent, fetchImpl, log });
  const od = new OpenDesktop({ session, baseUrl: cfg.baseUrl, productId: cfg.productId, dryRun: cfg.dryRun, log });

  if (cfg.dryRun && (!cfg.username || !cfg.password)) {
    log('dry run without credentials: inputs are valid; nothing was sent to the site');
    for (const p of paths) log(`  would upload ${basename(p)}`);
    for (const u of cfg.urls) log(`  would add the link ${u}`);
    for (const [kind, w] of Object.entries(cfg.tags)) log(`  would set ${kind}: ${w.map((x) => x.id ?? `"${x.wanted}"`).join(', ')}`);
    if (cfg.archivePrevious !== 'none') log(`  would archive previous files (${cfg.archivePrevious}, ${cfg.archiveMethod})`);
    if (cfg.changelogText) log(`  would save the changelog "${cfg.changelogTitle}"`);
    if (cfg.version) log(`  would set the product version to ${cfg.version}`);
    return result;
  }

  log(`signing in to ${cfg.baseUrl}`);
  await od.login(cfg.username, cfg.password);
  const ctx = await od.openProduct();
  result.previousVersion = ctx.version;
  log(`product ${cfg.productId}: "${ctx.title ?? '?'}", version ${ctx.version || '(none)'}`);

  const previous = await od.listFiles();
  log(`active files: ${previous.length ? previous.map((f) => `${f.name} (${f.id})`).join(', ') : 'none'}`);

  // Resolve tags before uploading anything, so a typo fails the run early.
  let tagPlan = [];
  if (Object.keys(cfg.tags).length) {
    const groups = normalizeGroups(await od.tagGroups());
    tagPlan = resolveTags(cfg.tags, groups);
    for (const t of tagPlan) log(`tags: ${t.groupName} = ${t.tagIds.join(', ')}`);
  }

  const added = [];
  for (const p of paths) {
    log(`uploading ${basename(p)}`);
    added.push(await od.uploadFile(p));
  }
  for (const u of cfg.urls) {
    log(`adding the link ${u}`);
    added.push(await od.addLink(u, { filename: cfg.linkName ?? undefined, description: cfg.fileDescription ?? undefined }));
  }

  for (const f of added) {
    await od.updateFile(f.id, { version: cfg.fileVersion ?? undefined, description: cfg.fileDescription ?? undefined, ocsCompatible: cfg.ocsCompatible ?? undefined });
    for (const t of tagPlan) await od.setFileTags(f.id, t.groupId, t.tagIds, t.multi);
    result.fileIds.push(String(f.id));
  }

  const toArchive = selectArchive(previous, {
    mode: cfg.archivePrevious,
    pattern: cfg.archivePattern,
    newNames: new Set(added.map((f) => f.name)),
    newIds: new Set(added.map((f) => String(f.id))),
  });
  for (const f of toArchive) {
    log(`archiving ${f.name} (${f.id})`);
    await od.archiveFile(f.id, cfg.archiveMethod);
    result.archivedFileIds.push(String(f.id));
  }

  if (cfg.changelogText) {
    const how = await od.saveChangelog(cfg.changelogTitle, cfg.changelogText);
    log(`changelog "${cfg.changelogTitle}" ${cfg.dryRun ? `would be ${how}` : how}`);
  }

  if (cfg.version) {
    const r = await od.setProductVersion(cfg.version);
    log(r.changed ? `product version ${r.previous || '(none)'} -> ${cfg.version}${cfg.dryRun ? ' (dry run: not saved)' : ''}` : `product version already ${cfg.version}`);
  }

  result.planned = od.planned;
  log(cfg.dryRun ? `dry run done: ${od.planned.length} change(s) skipped` : `published: ${result.productUrl}`);
  return result;
}
