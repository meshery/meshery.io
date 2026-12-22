'use strict';

// Guards against serializing whole Jekyll collection documents into a page with
// `jsonify`. `{{ site.models | jsonify }}` outputs every document in full
// (content, excerpt, frontmatter and the next/previous neighbours), which made
// /catalog/models/ 14 MB with data no script read (#3518). Serializing single
// fields such as `{{ post.title | jsonify }}` is fine.

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const yaml = require('js-yaml');

const repoRoot = path.join(__dirname, '..');
const SCANNED_DIRS = ['_includes', '_layouts', 'collections/_pages'];
const SCANNED_EXTENSIONS = new Set(['.html', '.md', '.json', '.xml', '.txt', '.liquid']);

// Filters whose output no longer contains whole documents: a count, or a
// list of plain field values. `first` and `last` are not here: they return a
// whole document.
const REDUCING_FILTER = /^(size|map)\b/;

function collectionLabels() {
  const config = yaml.load(fs.readFileSync(path.join(repoRoot, '_config.yml'), 'utf8'));
  return ['posts', ...Object.keys(config.collections || {})];
}

function frontMatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? yaml.load(match[1]) || {} : {};
}

function escapeRegex(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Splits a Liquid expression on `|`, ignoring pipes inside quoted strings.
function splitFilters(expression) {
  const parts = [];
  let current = '';
  let quote = null;
  for (const char of expression) {
    if (quote) {
      if (char === quote) quote = null;
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '|') {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current.trim());
  return parts;
}

// Returns one finding per `jsonify` that serializes whole collection documents.
function findCollectionJsonify(source, labels) {
  const wholeCollection = new RegExp(`^site\\.(${labels.map(escapeRegex).join('|')})$`);
  const docVars = new Set();

  // A bare variable or `site.<collection>` (no property access) that holds documents.
  const holdsDocuments = (operand) => wholeCollection.test(operand) || docVars.has(operand);

  // Follows the value through its filters in order: `map`/`size` reduce it to
  // plain values, `concat:` with documents brings whole documents back, and
  // every other filter (sort, where, first, last, ...) keeps what it was given.
  const carriesDocuments = (expression) => {
    const [subject, ...filters] = splitFilters(expression);
    let documents = holdsDocuments(subject);
    for (const filter of filters) {
      const [, name, argument = ''] = filter.match(/^([\w-]+)\s*:?\s*(.*)$/s) || [];
      if (REDUCING_FILTER.test(filter)) documents = false;
      else if (name === 'concat' && holdsDocuments(argument.trim())) documents = true;
    }
    return documents;
  };

  // Walk assigns and outputs in source order, so an assign only affects the
  // outputs after it.
  const findings = [];
  const tags = /\{%-?\s*assign\s+([\w-]+)\s*=\s*([\s\S]*?)-?%\}|\{\{-?([\s\S]*?)-?\}\}/g;
  for (const match of source.matchAll(tags)) {
    const [, name, assigned, output] = match;
    if (name) {
      if (carriesDocuments(assigned)) docVars.add(name);
      else docVars.delete(name);
      continue;
    }

    const filters = splitFilters(output);
    const jsonifyAt = filters.findIndex((filter, index) => index > 0 && /^jsonify\b/.test(filter));
    if (jsonifyAt === -1) continue;

    if (carriesDocuments(filters.slice(0, jsonifyAt).join(' | '))) {
      const line = source.slice(0, match.index).split('\n').length;
      findings.push({ line, expression: match[0].trim() });
    }
  }
  return findings;
}

function listTemplates() {
  const files = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (SCANNED_EXTENSIONS.has(path.extname(entry.name))) files.push(full);
    }
  };
  for (const dir of SCANNED_DIRS) walk(path.join(repoRoot, dir));
  return files;
}

test('detector flags whole-collection jsonify and allows field-level jsonify', () => {
  const labels = ['posts', 'models', 'custom-models'];

  // The block removed from collections/_pages/models.html in #3518.
  const removedBlock = `
{% assign models = site.models | concat: site.custom-models | sort_natural: "name" %}
<script>
    var models = {{ models | jsonify }};
</script>`;
  assert.equal(findCollectionJsonify(removedBlock, labels).length, 1);
  assert.equal(findCollectionJsonify(removedBlock, labels)[0].line, 4);

  assert.equal(findCollectionJsonify('{{ site.posts | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{{- site.models | sort: "name" | jsonify -}}', labels).length, 1);
  assert.equal(
    findCollectionJsonify('{% assign a = site.models %}{% assign b = a | reverse %}{{ b | jsonify }}', labels).length,
    1,
    'follows an assigned list through another assign'
  );

  // A single document is still a whole document (content, excerpt, neighbours).
  assert.equal(findCollectionJsonify('{{ site.models | first | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{{ site.posts | last | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{% assign m = site.models | first %}{{ m | jsonify }}', labels).length, 1);

  // Outputs are checked against the assigns before them, not after.
  assert.equal(
    findCollectionJsonify('{% assign models = site.models %}{{ models | jsonify }}{% assign models = "x" %}', labels)
      .length,
    1,
    'a later reassign does not hide an earlier serialization'
  );

  // Filters apply in order: concat after map brings whole documents back.
  assert.equal(
    findCollectionJsonify('{{ site.models | map: "name" | concat: site.posts | jsonify }}', labels).length,
    1
  );
  assert.equal(
    findCollectionJsonify('{% assign x = site.models | map: "name" | concat: site.posts %}{{ x | jsonify }}', labels)
      .length,
    1
  );

  const allowed = [
    '{{ post.title | jsonify }}',
    '{{ site.title | jsonify }}',
    '{{ site.data.leaderboard.periods | jsonify }}',
    '{{ site.models | size | jsonify }}',
    '{{ site.models | map: "name" | jsonify }}',
    '{% assign names = site.models | map: "name" %}{{ names | jsonify }}',
    '{% assign models = site.models %}{{ models.first.name | jsonify }}',
    '{% assign models = site.models %}{% assign models = "x" %}{{ models | jsonify }}',
    '{{ site.models | concat: site.posts | map: "name" | jsonify }}',
    '{{ site.models | map: "name" | concat: site.data.extra | jsonify }}',
    '{{ site.models | where: "category", "a|b" | size | jsonify }}',
  ];
  for (const source of allowed) {
    assert.deepEqual(findCollectionJsonify(source, labels), [], source);
  }
});

test('no published template serializes whole collection documents with jsonify', () => {
  const labels = collectionLabels();
  const offenders = [];

  for (const file of listTemplates()) {
    const source = fs.readFileSync(file, 'utf8');
    if (frontMatter(source).published === false) continue; // not built, so never shipped

    for (const finding of findCollectionJsonify(source, labels)) {
      offenders.push(`${path.relative(repoRoot, file)}:${finding.line}  ${finding.expression}`);
    }
  }

  assert.deepEqual(
    offenders,
    [],
    'Serialize only the fields a script needs (for example `| map: "name"`), not whole documents:\n' +
      offenders.join('\n')
  );
});

test('the models page still renders its cards from the full model list', () => {
  const source = fs.readFileSync(path.join(repoRoot, 'collections/_pages/models.html'), 'utf8');

  assert.match(
    source,
    /\{%\s*assign\s+models\s*=\s*site\.models\s*\|\s*concat:\s*site\.custom-models\s*\|\s*sort_natural:\s*"name"\s*%\}/,
    'the card loop needs the combined, sorted model list'
  );
  assert.match(source, /\{%\s*for\s+pattern\s+in\s+models\s*%\}/);
  assert.doesNotMatch(source, /var\s+models\s*=/, 'the unused models JSON must not come back');
});
