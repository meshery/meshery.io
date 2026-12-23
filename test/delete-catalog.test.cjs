'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const yaml = require('js-yaml');

const {
  normalizeCatalogType,
  validateCatalogId,
  deleteCatalogEntry,
} = require('../.github/scripts/delete-catalog-item.js');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-del-cat-'));
  fs.mkdirSync(path.join(dir, 'catalog'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'collections', '_catalog', 'deployment'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'collections', '_catalog', 'traffic-management'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'collections', '_catalog', 'wasm-filter'), { recursive: true });
  return dir;
}

test('delete-catalog-item removes valid pattern and normalizes spaced catalog types', () => {
  const repo = makeTempRepo();
  try {
    const id = 'ead48885-d494-4dfd-a53a-ddc7b05ee761';
    const artDir = path.join(repo, 'catalog', id, '0.0.1');
    const docPath = path.join(repo, 'collections', '_catalog', 'traffic-management', `${id}.md`);
    fs.mkdirSync(artDir, { recursive: true });
    fs.writeFileSync(path.join(artDir, 'design.yml'), 'name: sample\n');
    fs.writeFileSync(docPath, '---\nname: sample\n---\n');

    const keepPath = path.join(repo, 'catalog', 'keep-id');
    fs.mkdirSync(keepPath, { recursive: true });

    const res = deleteCatalogEntry({
      repoRoot: repo,
      catalogDir: path.join(repo, 'catalog'),
      collectionsDir: path.join(repo, 'collections', '_catalog'),
      rawType: 'Traffic Management',
      defaultType: 'deployment',
      rawId: id,
      label: 'pattern_id',
    });

    assert.equal(res.skipped, false);
    assert.equal(res.deleted.length, 2);
    assert.equal(fs.existsSync(path.join(repo, 'catalog', id)), false);
    assert.equal(fs.existsSync(docPath), false);
    assert.equal(fs.existsSync(keepPath), true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('delete-catalog-item rejects traversal, glob, shell-injection, and symlink inputs', () => {
  for (const badId of [
    '..',
    '../secret',
    'foo/bar',
    'foo\\bar',
    '$(id)',
    '`id`',
    'abc;rm -rf /',
    'abc*',
    'abc def',
    '.hidden',
    'a..b',
    'abc\nxyz',
  ]) {
    assert.throws(() => validateCatalogId(badId, 'pattern_id'), `expected rejection for ${badId}`);
  }

  for (const badType of [
    '..',
    '../deployment',
    'deployment/extra',
    '$(id)',
    'deployment;id',
    'deployment*',
    'type\\sub',
  ]) {
    assert.throws(() => normalizeCatalogType(badType, 'deployment'), `expected rejection for ${badType}`);
  }

  const repo = makeTempRepo();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-outside-'));
  try {
    const sentinel = path.join(outside, 'keep.txt');
    fs.writeFileSync(sentinel, 'do not delete');

    const linkPath = path.join(repo, 'catalog', 'symlink-id');
    try {
      fs.symlinkSync(outside, linkPath, 'junction');
    } catch {
      return; // Skip symlink assertion if OS denies symlink creation
    }

    assert.throws(() =>
      deleteCatalogEntry({
        repoRoot: repo,
        catalogDir: path.join(repo, 'catalog'),
        collectionsDir: path.join(repo, 'collections', '_catalog'),
        rawType: 'Deployment',
        defaultType: 'deployment',
        rawId: 'symlink-id',
        label: 'pattern_id',
      })
    );
    assert.equal(fs.existsSync(sentinel), true);
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

test('delete-catalog-item skips empty IDs and defaults empty type cleanly', () => {
  const repo = makeTempRepo();
  try {
    const empty = deleteCatalogEntry({
      repoRoot: repo,
      catalogDir: path.join(repo, 'catalog'),
      collectionsDir: path.join(repo, 'collections', '_catalog'),
      rawType: '',
      defaultType: 'deployment',
      rawId: '',
      label: 'pattern_id',
    });
    assert.equal(empty.skipped, true);
    assert.deepEqual(empty.deleted, []);
    assert.equal(normalizeCatalogType('', 'deployment'), 'deployment');
    assert.equal(normalizeCatalogType('   ', 'wasm-filter'), 'wasm-filter');
  } finally {
    fs.rmSync(repo, { recursive: true, force: true });
  }
});

test('privileged workflows pass untrusted event fields via env and pin actions to SHAs', () => {
  const workflows = [
    '.github/workflows/delete-catalog.yml',
    '.github/workflows/slack.yml',
    '.github/workflows/tweet-label.yaml',
  ];
  const pinnedRef = /@[0-9a-f]{40}$/;

  for (const wfPath of workflows) {
    const raw = read(wfPath);
    const doc = yaml.load(raw);
    assert.ok(doc && doc.jobs, `${wfPath} should parse as valid YAML`);

    for (const [jobName, job] of Object.entries(doc.jobs)) {
      for (const step of job.steps || []) {
        if (step.uses) {
          assert.match(step.uses, pinnedRef, `${wfPath} ${jobName} uses unpinned action ${step.uses}`);
        }
        if (step.run) {
          assert.doesNotMatch(step.run, /\$\{\{\s*github\.(event|actor|repository)\b/, `${wfPath} ${jobName} interpolates github context directly into run:`);
        }
      }
    }
  }

  const delDoc = yaml.load(read('.github/workflows/delete-catalog.yml'));
  assert.ok(delDoc.concurrency && delDoc.concurrency.group, 'delete-catalog.yml should define concurrency group');
  assert.equal(delDoc.concurrency['cancel-in-progress'], false, 'delete-catalog.yml should not cancel in-progress runs');
  assert.equal(delDoc.concurrency.queue, 'max', 'delete-catalog.yml should retain queued pending deletion requests');
  assert.doesNotMatch(read('.github/workflows/delete-catalog.yml'), /rm\s+-rf/);

  const slackRaw = read('.github/workflows/slack.yml');
  assert.doesNotMatch(slackRaw, /payload:\s*\|\s*[\s\S]*\$\{\{\s*github\./);
});
