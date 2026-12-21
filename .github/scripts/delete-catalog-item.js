'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const SAFE_TYPE_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;

function normalizeCatalogType(rawType, defaultType) {
  const value = String(rawType ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  const candidate = value || defaultType;
  if (!SAFE_TYPE_PATTERN.test(candidate)) {
    throw new Error(`Invalid catalog type: ${JSON.stringify(rawType)}`);
  }
  return candidate;
}

function validateCatalogId(rawId, label) {
  const id = String(rawId ?? '').trim();
  if (!id) return '';
  if (!SAFE_ID_PATTERN.test(id)) {
    throw new Error(`Invalid ${label}: ${JSON.stringify(rawId)}`);
  }
  return id;
}

function assertContainedPath(rootDir, targetPath) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Refusing path outside ${resolvedRoot}: ${resolvedTarget}`);
  }
  return resolvedTarget;
}

function isSymlink(targetPath) {
  try {
    return fs.lstatSync(targetPath).isSymbolicLink();
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

function assertNoSymlinkAncestors(repoRoot, targetPath) {
  const resolvedRoot = path.resolve(repoRoot);
  const resolvedTarget = path.resolve(targetPath);
  const rel = path.relative(resolvedRoot, resolvedTarget);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Refusing path outside ${resolvedRoot}: ${resolvedTarget}`);
  }
  let current = resolvedRoot;
  for (const part of rel.split(path.sep)) {
    current = path.join(current, part);
    if (isSymlink(current)) {
      throw new Error(`Refusing symlink path: ${current}`);
    }
  }
}

function removeIfExists(repoRoot, allowedRoot, targetPath, { recursive = false } = {}) {
  const safeTarget = assertContainedPath(allowedRoot, targetPath);
  assertNoSymlinkAncestors(repoRoot, safeTarget);
  if (!fs.existsSync(safeTarget)) return false;
  fs.rmSync(safeTarget, { recursive, force: false });
  return true;
}

function deleteCatalogEntry({ repoRoot, catalogDir, collectionsDir, rawType, defaultType, rawId, label }) {
  const id = validateCatalogId(rawId, label);
  if (!id) {
    return { deleted: [], skipped: true };
  }

  const typeDirName = normalizeCatalogType(rawType, defaultType);
  const root = path.resolve(repoRoot);
  const safeCatalogDir = assertContainedPath(root, catalogDir);
  const safeCollectionsDir = assertContainedPath(root, collectionsDir);
  const typeDir = assertContainedPath(safeCollectionsDir, path.join(safeCollectionsDir, typeDirName));

  const artifactPath = path.join(safeCatalogDir, id);
  const docPath = path.join(typeDir, `${id}.md`);

  const deleted = [];
  if (removeIfExists(root, safeCatalogDir, artifactPath, { recursive: true })) {
    deleted.push(artifactPath);
  }
  if (removeIfExists(root, typeDir, docPath, { recursive: false })) {
    deleted.push(docPath);
  }
  return { deleted, skipped: false };
}

function main() {
  const repoRoot = path.resolve(process.env.REPO_ROOT || process.cwd());
  const catalogDir = path.join(repoRoot, process.env.MESHERY_CATALOG_FILES_DIR || 'catalog');
  const collectionsDir = path.join(repoRoot, 'collections', '_catalog');
  const rawType = process.env.CATALOG_TYPE || '';

  const jobs = [
    { label: 'pattern_id', rawId: process.env.PATTERN_ID || '', defaultType: 'deployment' },
    { label: 'filter_id', rawId: process.env.FILTER_ID || '', defaultType: 'wasm-filter' },
  ];

  for (const job of jobs) {
    const result = deleteCatalogEntry({
      repoRoot,
      catalogDir,
      collectionsDir,
      rawType,
      defaultType: job.defaultType,
      rawId: job.rawId,
      label: job.label,
    });
    if (result.skipped) {
      console.log(`No ${job.label} to delete`);
    } else if (result.deleted.length === 0) {
      console.log(`No matching files found for ${job.label}`);
    } else {
      console.log(`Deleted ${result.deleted.join(', ')}`);
    }
  }
}

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = {
  normalizeCatalogType,
  validateCatalogId,
  assertContainedPath,
  deleteCatalogEntry,
};
