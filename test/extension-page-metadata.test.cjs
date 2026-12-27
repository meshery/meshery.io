'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const pluginPath = path.join(repoRoot, '_plugins', 'extension_page_metadata.rb');

function buildRubyEnv() {
  const bundleBase = path.join(repoRoot, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  // Force UTF-8 so the inline Ruby below parses the same in every locale.
  return { ...process.env, GEM_PATH: gemPath, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
}

const rubyEnv = buildRubyEnv();
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
function runRubyJson(script) {
  const result = spawnSync('ruby', ['-'], {
    cwd: repoRoot,
    env: rubyEnv,
    input: script,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `ruby exited with ${result.status}: ${result.stderr || result.stdout}`
  );
  return JSON.parse(result.stdout.trim());
}

test('extension metadata plugin sets the title from name and the description from extensionInfo', { skip: !hasRuby }, () => {
  const results = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}

    Collection = Struct.new(:label)
    Doc = Struct.new(:collection, :data)
    extensions = Collection.new("extensions")

    cases = {
      generated: Doc.new(extensions, {
        "name" => "Helm Plugin for Kanvas Snapshot ",
        "title" => "Helm Kanvas Snapshot",
        "extensionInfo" => "Meshery&apos;s Helm\\nplugin.\\n\\nSecond paragraph.\\n"
      }),
      long_text: Doc.new(extensions, {
        "name" => "Long",
        "extensionInfo" => "A fairly long sentence about Meshery, " * 10
      }),
      explicit_description: Doc.new(extensions, {
        "name" => "Kanvas",
        "description" => "Written by hand",
        "extensionInfo" => "Should not be used"
      }),
      nothing_to_use: Doc.new(extensions, { "name" => "", "title" => "Kept Title", "extensionInfo" => " " }),
      not_text: Doc.new(extensions, { "name" => "Listed", "extensionInfo" => ["First", "Second"] }),
      other_collection: Doc.new(Collection.new("catalog"), {
        "name" => "A Design",
        "extensionInfo" => "Should stay untouched"
      })
    }

    out = {}
    cases.each do |key, doc|
      ExtensionPageMetadata.apply(doc)
      out[key] = doc.data.slice("title", "description", "hide_description")
    end

    puts JSON.generate(out)
  `);

  assert.deepEqual(results.generated, {
    title: 'Helm Plugin for Kanvas Snapshot',
    description: "Meshery's Helm plugin.",
    hide_description: true,
  });

  assert.ok(results.long_text.description.length <= 160, 'description fits a search snippet');
  assert.match(results.long_text.description, /\w…$/);

  assert.deepEqual(results.explicit_description, { title: 'Kanvas', description: 'Written by hand' });
  assert.deepEqual(results.nothing_to_use, { title: 'Kept Title' });
  assert.deepEqual(results.not_text, { title: 'Listed' });
  assert.deepEqual(results.other_collection, {});
});
