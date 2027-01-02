'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { rubySkipReason } = require('./helpers/ruby-version.cjs');

const repoRoot = path.join(__dirname, '..');
const pluginPath = path.join(repoRoot, '_plugins', 'model_page_metadata.rb');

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
const skipRuby = rubySkipReason();
const hasJekyllGems =
  !skipRuby &&
  spawnSync('ruby', ['-'], {
    cwd: repoRoot,
    env: rubyEnv,
    input: 'require "jekyll"; require "jekyll-seo-tag"',
    encoding: 'utf8',
  }).status === 0;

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

test('model metadata plugin sets the title from name and builds a description from subtitle and features', { skip: skipRuby }, () => {
  const results = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}

    Collection = Struct.new(:label)
    Doc = Struct.new(:collection, :data)

    long_subtitle = "Collaborative and visual infrastructure as design for " + ("Very Long Model Name " * 10)

    cases = {
      generated: Doc.new(Collection.new("models"), {
        "name" => "Google Cloud Platform",
        "title" => "Gcp",
        "subtitle" => "Collaborative and visual infrastructure as design for Google Cloud Platform",
        "featureList" => ["Drag-and-drop your cloud native infrastructure", "Second feature"],
        "description" => nil
      }),
      explicit_description: Doc.new(Collection.new("models"), {
        "name" => "Linkerd",
        "subtitle" => "Should not be used",
        "featureList" => ["Should not be used"],
        "description" => "Explicit description from the spreadsheet"
      }),
      punctuation_and_whitespace: Doc.new(Collection.new("models"), {
        "name" => "  NATS   Operator ",
        "subtitle" => "Secure messaging!",
        "featureList" => ["  ", "  Isolate\\n  message topics  "],
        "description" => "   "
      }),
      subtitle_only: Doc.new(Collection.new("models"), {
        "name" => "Only Subtitle",
        "subtitle" => "Just a subtitle",
        "featureList" => []
      }),
      nothing_to_use: Doc.new(Collection.new("models"), {
        "name" => "",
        "title" => "Kept Title"
      }),
      long_text: Doc.new(Collection.new("models"), {
        "name" => "Long",
        "subtitle" => long_subtitle,
        "featureList" => ["Feature"]
      }),
      custom_model: Doc.new(Collection.new("custom-models"), {
        "name" => "Exoscale Icons",
        "subtitle" => "Icons by Exoscale",
        "featureList" => ["Use them in designs"]
      }),
      keeps_hide_flag: Doc.new(Collection.new("models"), {
        "name" => "Shown",
        "subtitle" => "Shown subtitle",
        "hide_description" => false
      }),
      colon_subtitle: Doc.new(Collection.new("models"), {
        "name" => "Colon",
        "subtitle" => "A suite of cloud services:",
        "featureList" => ["Compute, storage;"]
      }),
      closing_quote: Doc.new(Collection.new("models"), {
        "name" => "Quote",
        "subtitle" => 'Its motto is "Mesh it."',
        "featureList" => ["Deploys anywhere (see docs.)"]
      }),
      closing_bracket: Doc.new(Collection.new("models"), {
        "name" => "Bracket",
        "subtitle" => "Visual design for Open Policy Agent (OPA)",
        "featureList" => ["Policy-based control"]
      }),
      punctuation_only: Doc.new(Collection.new("models"), {
        "name" => "Punctuation Only",
        "subtitle" => " : ",
        "featureList" => ["Real feature"]
      }),
      non_string_entries: Doc.new(Collection.new("models"), {
        "name" => "Mixed Types",
        "subtitle" => { "text" => "not a string" },
        "featureList" => [{ "title" => "a mapping" }, ["a", "list"], 42, "The first string feature"]
      }),
      other_collection: Doc.new(Collection.new("catalog"), {
        "name" => "A Design",
        "subtitle" => "Should stay untouched"
      })
    }

    out = {}
    cases.each do |key, doc|
      ModelPageMetadata.apply(doc)
      out[key] = doc.data.slice("title", "description", "hide_description")
    end

    puts JSON.generate(out)
  `);

  assert.equal(results.generated.title, 'Google Cloud Platform');
  assert.equal(
    results.generated.description,
    'Collaborative and visual infrastructure as design for Google Cloud Platform. Drag-and-drop your cloud native infrastructure.'
  );
  assert.equal(results.generated.hide_description, true);

  assert.equal(results.explicit_description.title, 'Linkerd');
  assert.equal(results.explicit_description.description, 'Explicit description from the spreadsheet');
  assert.equal(results.explicit_description.hide_description, undefined);

  assert.equal(results.punctuation_and_whitespace.title, 'NATS Operator');
  assert.equal(results.punctuation_and_whitespace.description, 'Secure messaging! Isolate message topics.');

  assert.equal(results.subtitle_only.description, 'Just a subtitle.');

  assert.equal(results.nothing_to_use.title, 'Kept Title');
  assert.equal(results.nothing_to_use.description, undefined);
  assert.equal(results.nothing_to_use.hide_description, undefined);

  assert.ok(results.long_text.description.length <= 160, 'description fits a search snippet');
  assert.ok(results.long_text.description.endsWith('…'));
  assert.ok(!/\s…$/.test(results.long_text.description), 'cut at a word boundary');

  assert.equal(results.custom_model.title, 'Exoscale Icons');
  assert.equal(results.custom_model.description, 'Icons by Exoscale. Use them in designs.');

  assert.equal(results.keeps_hide_flag.hide_description, false);

  assert.equal(results.colon_subtitle.description, 'A suite of cloud services. Compute, storage.');
  assert.equal(results.closing_quote.description, 'Its motto is "Mesh it." Deploys anywhere (see docs.)');
  assert.equal(
    results.closing_bracket.description,
    'Visual design for Open Policy Agent (OPA). Policy-based control.'
  );
  assert.equal(results.punctuation_only.description, 'Real feature.');
  assert.equal(results.non_string_entries.description, 'The first string feature.');

  assert.equal(results.other_collection.title, undefined);
  assert.equal(results.other_collection.description, undefined);
});

test('model pages render their own title and description and are described as a WebPage', { skip: !hasJekyllGems }, () => {
  const results = runRubyJson(`
    require "json"
    require "jekyll"
    require "jekyll-seo-tag"
    require "jekyll-feed"
    require ${JSON.stringify(pluginPath)}

    config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset

    header_path = File.join(${JSON.stringify(repoRoot)}, "_includes", "header.html")
    template = site.liquid_renderer.file(header_path).parse(File.read(header_path, encoding: "UTF-8"))

    render_head = lambda do |label, data, rel_path|
      collection = Jekyll::Collection.new(site, label)
      full_path = File.join(${JSON.stringify(repoRoot)}, rel_path)
      doc = Jekyll::Document.new(full_path, :site => site, :collection => collection)
      # Apply _config.yml front matter defaults the way Jekyll does when reading.
      doc.merge_data!(site.frontmatter_defaults.all(doc.relative_path, label.to_sym))
      doc.merge_data!(data)
      doc.data["date"] ||= site.time
      ModelPageMetadata.apply(doc)

      registers = { :site => site, :page => doc.to_liquid }
      payload = site.site_payload.merge("page" => doc.to_liquid)
      template.render!(payload, :registers => registers).split("</head>").first
    end

    puts JSON.generate(
      "model" => render_head.call(
        "models",
        {
          "name" => "Google Cloud Platform",
          "subtitle" => "Collaborative and visual infrastructure as design for Google Cloud Platform",
          "featureList" => ["Model your GCP resources"],
          "description" => nil
        },
        "collections/_models/gcp/gcp.md"
      ),
      "extension" => render_head.call(
        "extensions",
        { "title" => "Kanvas", "description" => "Kanvas extension" },
        "collections/_extensions/kanvas.md"
      )
    )
  `);

  const ldTypes = (head) =>
    [...head.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)]
      .map((match) => JSON.parse(match[1]))
      .map((data) => data['@type']);

  const model = results.model;
  assert.match(model, /<title>Google Cloud Platform \| Meshery<\/title>/);
  assert.match(model, /<meta property="og:title" content="Google Cloud Platform" \/>/);
  assert.match(
    model,
    /<meta name="description" content="Collaborative and visual infrastructure as design for Google Cloud Platform\. Model your GCP resources\." \/>/
  );
  assert.ok(!model.includes('content="The extensible cloud native manager'), 'no site-wide fallback description');
  assert.ok(ldTypes(model).includes('WebPage'), 'model page is described as a WebPage');
  assert.ok(!ldTypes(model).includes('BlogPosting'), 'model page is not a BlogPosting');

  assert.ok(ldTypes(results.extension).includes('WebPage'));
  assert.ok(!ldTypes(results.extension).includes('BlogPosting'));
});
