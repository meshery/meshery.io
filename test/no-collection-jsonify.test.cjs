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
const SCANNED_EXTENSIONS = new Set(['.html', '.md', '.json', '.xml', '.txt', '.liquid', '.js']);
// Never part of the site source. Jekyll also skips anything starting with a dot.
const SKIPPED_DIRS = new Set(['node_modules', 'vendor', '_site']);
// Liquid in these is rendered by whatever includes it, front matter or not.
const PARTIAL_DIRS = ['_includes', '_layouts'];

// Filters whose output no longer contains whole documents: a count, or a
// list of plain field values. `first` and `last` are not here: they return a
// whole document.
const REDUCING_FILTER = /^(size|map)\b/;

function siteConfig() {
  return yaml.load(fs.readFileSync(path.join(repoRoot, '_config.yml'), 'utf8'));
}

function collectionLabels() {
  return ['posts', ...Object.keys(siteConfig().collections || {})];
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
  const collectionName = new RegExp(`^site\\.(${labels.map(escapeRegex).join('|')})$`);
  let docVars = new Set();
  // Liquid gives a for/tablerow variable its own scope, while `assign` always
  // writes the outer scope: track loop variables separately.
  const loopBindings = [];

  // An operand holds documents when it is `site.<collection>` (or
  // `site["<collection>"]`) or a variable assigned from one, optionally followed
  // by accessors that select documents: an index such as `[0]` or `[i]`, or
  // `.first` / `.last`. Field access, `.name` or `["name"]`, does not.
  const holdsDocuments = (operand) => {
    const base = operand
      .replace(/^site\s*\[\s*(["'])([\w-]+)\1\s*\]/, 'site.$2')
      .replace(/(\[\s*(-?\d+|[A-Za-z_][\w.]*)\s*\]|\.(first|last)\b)+$/, '');
    // A loop variable shadows an outer variable of the same name inside its loop.
    const binding = loopBindings.findLast((entry) => entry.name === base);
    if (binding) return binding.isDocument;
    return collectionName.test(base) || docVars.has(base);
  };

  // Follows the value through its filters in order: `map`/`size` reduce it to
  // plain values, `concat:` or `default:` with documents can bring whole
  // documents back, and every other filter (sort, where, first, last, ...)
  // keeps what it was given. `map: "next"` / `map: "previous"` are not a
  // reduction: on documents they return the neighbouring documents.
  const carriesDocuments = (expression) => {
    const [subject, ...filters] = splitFilters(expression);
    let documents = holdsDocuments(subject);
    for (const filter of filters) {
      const [, name, argument = ''] = filter.match(/^([\w-]+)\s*:?\s*(.*)$/s) || [];
      if (name === 'map' && /^(["']?)(next|previous)\1$/.test(argument.trim())) continue;
      if (REDUCING_FILTER.test(filter)) documents = false;
      else if ((name === 'concat' || name === 'default') && holdsDocuments(argument.trim())) documents = true;
    }
    return documents;
  };

  // Comment blocks are never rendered: blank them out, keeping line numbers.
  const blankComments = (text) =>
    text.replace(/\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, (block) =>
      block.replace(/[^\n]/g, ' ')
    );

  // Walk block tags, assigns and outputs in source order, so an assign only
  // affects the outputs after it. Each branch of an if/unless/case/for block
  // starts from the state before the block, so assigns in a branch (including
  // reductions such as `map`) apply to the rest of that branch. When the block
  // ends, a variable holds documents if it did in any branch, at any `break` or
  // `continue` inside a loop, or before the block when no `else` guarantees that
  // one branch runs.
  const findings = [];
  const tags =
    /\{%-?\s*(if|unless|case|for|tablerow|elsif|else|when|break|continue|endif|endunless|endcase|endfor|endtablerow)\b[\s\S]*?-?%\}|\{%-?\s*assign\s+([\w-]+)\s*=\s*([\s\S]*?)-?%\}|\{\{-?([\s\S]*?)-?\}\}/g;
  const frames = [];
  const union = (...sets) => new Set(sets.flatMap((set) => [...set]));
  for (const match of blankComments(source).matchAll(tags)) {
    const [, block, name, assigned, output] = match;
    if (block) {
      if (block === 'break' || block === 'continue') {
        // An early exit: the state here is one way the loop can end.
        const loopFrame = frames.findLast((frame) => frame.isLoop);
        if (loopFrame) loopFrame.exits = union(loopFrame.exits, docVars);
      } else if (['elsif', 'else', 'when'].includes(block)) {
        const frame = frames[frames.length - 1];
        if (frame) {
          frame.merged = union(frame.merged, docVars);
          docVars = new Set(frame.before);
          if (block === 'else') frame.exhaustive = true; // one branch always runs
          // A loop's else runs only when there is nothing to iterate, without
          // the loop variable: from here on the name means the outer variable.
          if (frame.isLoop && frame.hasBinding) {
            loopBindings.pop();
            frame.hasBinding = false;
          }
        }
      } else if (block.startsWith('end')) {
        const frame = frames.pop();
        if (frame) {
          docVars = union(frame.merged, frame.exits, docVars, frame.exhaustive ? [] : frame.before);
          if (frame.hasBinding) loopBindings.pop();
        }
      } else {
        const frame = { before: new Set(docVars), merged: new Set(), exits: new Set() };
        // {% for model in site.models %}: each model is a whole document.
        const loop = match[0].match(/^\{%-?\s*(?:for|tablerow)\s+([\w-]+)\s+in\s+(.+?)\s*-?%\}$/s);
        if (loop) {
          frame.isLoop = true;
          const isDocument = carriesDocuments(loop[2].split(/\s+(?:limit|offset|reversed|cols)\b/)[0]);
          loopBindings.push({ name: loop[1], isDocument });
          frame.hasBinding = true;
        }
        frames.push(frame);
      }
      continue;
    }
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

// Every file Jekyll renders: partials, plus any file with front matter outside
// the directories Jekyll skips (underscore directories other than collections,
// and the `exclude` list in _config.yml).
function listTemplates() {
  const config = siteConfig();
  const collectionsDir = config.collections_dir || '';
  const excluded = new Set((config.exclude || []).map((entry) => entry.replace(/\/$/, '')));
  const files = [];

  const walk = (dir, isPartial) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const relative = path.relative(repoRoot, full);
      if (entry.name.startsWith('.') || SKIPPED_DIRS.has(entry.name) || excluded.has(relative)) continue;
      if (entry.isDirectory()) {
        const underscored = entry.name.startsWith('_');
        const inCollections = collectionsDir && path.dirname(relative) === collectionsDir;
        if (!underscored || inCollections || isPartial) walk(full, isPartial);
      } else if (SCANNED_EXTENSIONS.has(path.extname(entry.name))) {
        if (isPartial || /^---\r?\n/.test(fs.readFileSync(full, 'utf8').slice(0, 5))) files.push(full);
      }
    }
  };

  walk(repoRoot, false);
  for (const dir of PARTIAL_DIRS) walk(path.join(repoRoot, dir), true);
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

  // `default:` can return the collection when the input is nil.
  assert.equal(findCollectionJsonify('{{ x | default: site.models | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{% assign y = x | default: site.models %}{{ y | jsonify }}', labels).length, 1);

  // Indexed and first/last accessors select whole documents.
  assert.equal(findCollectionJsonify('{{ site.models[0] | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{{ site.models.first | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{% assign m = site.models[0] %}{{ m | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify('{% assign ms = site.models %}{{ ms[1] | jsonify }}', labels).length, 1);

  // An assign in a block that may not run does not clear the alias.
  assert.equal(
    findCollectionJsonify('{% assign m = site.models %}{% if x %}{% assign m = "y" %}{% endif %}{{ m | jsonify }}', labels)
      .length,
    1
  );
  assert.equal(
    findCollectionJsonify(
      '{% assign m = site.models %}{% case x %}{% when 1 %}{% assign m = 1 %}{% endcase %}{{ m | jsonify }}',
      labels
    ).length,
    1
  );

  // A loop variable over a collection is a whole document.
  assert.equal(findCollectionJsonify('{% for m in site.models %}{{ m | jsonify }}{% endfor %}', labels).length, 1);
  assert.equal(
    findCollectionJsonify('{% for m in site.models limit: 3 reversed %}{{ m | jsonify }}{% endfor %}', labels).length,
    1
  );

  // Bracket forms: a collection root in brackets and a numeric index are documents.
  assert.equal(findCollectionJsonify('{{ site["models"] | jsonify }}', labels).length, 1);
  assert.equal(findCollectionJsonify("{{ site['models'][0] | jsonify }}", labels).length, 1);

  // Docs assigned in one branch are still documents after the block.
  assert.equal(
    findCollectionJsonify(
      '{% if x %}{% assign m = site.models %}{% else %}{% assign m = "y" %}{% endif %}{{ m | jsonify }}',
      labels
    ).length,
    1
  );
  // An alias assigned inside a loop body survives the loop.
  assert.equal(
    findCollectionJsonify(
      '{% for p in site.posts %}{% assign keep = site.models %}{% endfor %}{{ keep | jsonify }}',
      labels
    ).length,
    1
  );

  // Liquid scoping: `assign` writes the outer scope, the loop variable is local.
  assert.equal(
    findCollectionJsonify('{% for m in site.posts %}{% assign m = site.models %}{% endfor %}{{ m | jsonify }}', labels)
      .length,
    1,
    'an assign to the loop name is kept after the loop'
  );
  assert.equal(
    findCollectionJsonify('{% for m in site.models %}{% assign m = "x" %}{{ m | jsonify }}{% endfor %}', labels).length,
    1,
    'inside the loop the name still refers to the loop variable'
  );

  // break/continue: the state at the exit is one way the loop can end.
  assert.equal(
    findCollectionJsonify(
      '{% for p in site.posts %}{% assign m = site.models %}{% break %}{% assign m = "x" %}{% endfor %}{{ m | jsonify }}',
      labels
    ).length,
    1
  );
  assert.equal(
    findCollectionJsonify(
      '{% for p in site.posts %}{% assign m = site.models %}{% if p.x %}{% continue %}{% endif %}{% assign m = "x" %}{% endfor %}{{ m | jsonify }}',
      labels
    ).length,
    1
  );

  // map: "next" / "previous" on documents returns the neighbouring documents.
  assert.equal(findCollectionJsonify("{{ site.models | map: 'next' | jsonify }}", labels).length, 1);
  assert.equal(findCollectionJsonify('{{ site.models | map: "previous" | jsonify }}', labels).length, 1);
  assert.equal(
    findCollectionJsonify("{% for n in site.models | map: 'next' %}{{ n | jsonify }}{% endfor %}", labels).length,
    1
  );

  // A loop's else branch has no loop variable: the name means the outer one.
  assert.equal(
    findCollectionJsonify(
      '{% assign m = site.models %}{% for m in page.items %}{% else %}{{ m | jsonify }}{% endfor %}',
      labels
    ).length,
    1
  );

  // Comment blocks are ignored, and line numbers stay correct after them.
  const commented = findCollectionJsonify(
    '{% assign m = site.models %}{% comment %}\n{% assign m = "y" %}\n{% endcomment %}\n{{ m | jsonify }}',
    labels
  );
  assert.equal(commented.length, 1);
  assert.equal(commented[0].line, 4);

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
    '{{ site.models[0].name | jsonify }}',
    '{{ site.models.first.name | jsonify }}',
    '{{ x | default: site.models | map: "name" | jsonify }}',
    '{{ x | default: "none" | jsonify }}',
    '{% comment %}{{ site.models | jsonify }}{% endcomment %}',
    '{% assign m = site.models %}{% if x %}{% endif %}{% assign m = "y" %}{{ m | jsonify }}',
    '{% for post in site.posts %}{{ post.title | jsonify }}{% endfor %}',
    '{{ site.models[0]["name"] | jsonify }}',
    "{% assign ms = site.models %}{{ ms[0]['title'] | jsonify }}",
    '{% assign m = site.models %}{% if x %}{% assign m = site.models | map: "name" %}{{ m | jsonify }}{% endif %}',
    '{% assign m = site.models %}{% if x %}{% assign m = 1 %}{% else %}{% assign m = 2 %}{% endif %}{{ m | jsonify }}',
    '{% assign m = "x" %}{% for m in site.models %}{% endfor %}{{ m | jsonify }}',
    '{% assign m = site.models %}{% for p in site.posts %}{% assign m = "x" %}{% endfor %}{% assign m = "y" %}{{ m | jsonify }}',
    "{{ site.models | map: 'name' | map: 'next' | jsonify }}",
    '{% for m in site.models %}{% else %}{{ m | jsonify }}{% endfor %}',
    '{% assign m = "x" %}{% for m in site.models %}{% else %}{% endfor %}{{ m | jsonify }}',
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

test('the scan covers every published template location', () => {
  const scanned = new Set(listTemplates().map((file) => path.relative(repoRoot, file)));

  for (const expected of [
    'collections/_pages/models.html',
    '_includes/header.html',
    '_layouts/default.html',
    'blog/search.json',
    'index.md',
  ]) {
    assert.ok(scanned.has(expected), `${expected} should be scanned`);
  }
  for (const file of scanned) {
    assert.ok(!/^(node_modules|_site|vendor|test)\//.test(file), `${file} should not be scanned`);
    assert.ok(!file.split(path.sep).some((part) => part.startsWith('.')), `${file} should not be scanned`);
  }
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
