'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const pluginPath = path.join(repoRoot, '_plugins', 'catalog_page_metadata.rb');

function buildRubyEnv() {
  const bundleBase = path.join(repoRoot, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  return { ...process.env, GEM_PATH: gemPath };
}

const rubyEnv = buildRubyEnv();
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
const hasJekyllGems =
  hasRuby &&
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

test('catalog metadata plugin decodes patternInfo and ignores placeholders and non-catalog docs', { skip: !hasRuby }, () => {
  const results = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}

    Collection = Struct.new(:label)
    Doc = Struct.new(:collection, :data)

    cases = {
      encoded: Doc.new(Collection.new("catalog"), {
        "name" => "SmartNote",
        "image" => "/assets/images/logos/service-mesh-pattern.svg",
        "patternInfo" => "A%20%22quoted%22%20design%20%C2%A0note\\nLine%202"
      }),
      empty_quotes: Doc.new(Collection.new("catalog"), {
        "name" => "Empty Placeholder",
        "patternInfo" => "\\"\\"\\n"
      }),
      encoded_empty_quotes: Doc.new(Collection.new("catalog"), {
        "name" => "Encoded Placeholder",
        "patternInfo" => "%22%22"
      }),
      explicit_description: Doc.new(Collection.new("catalog"), {
        "name" => "Custom Design",
        "image" => "/assets/images/custom.png",
        "description" => "Explicit summary",
        "patternInfo" => "Should%20not%20override"
      }),
      explicit_description_svg: Doc.new(Collection.new("catalog"), {
        "name" => "Custom SVG Design",
        "image" => "/assets/images/custom.SVG",
        "description" => "Explicit summary"
      }),
      missing_name: Doc.new(Collection.new("catalog"), {
        "name" => "",
        "patternInfo" => "Valid%20description"
      }),
      non_catalog: Doc.new(Collection.new("models"), {
        "name" => "Kubernetes",
        "image" => "/assets/images/kubernetes.svg",
        "patternInfo" => "Should%20stay%20untouched"
      }),
      invalid_utf8: Doc.new(Collection.new("catalog"), {
        "name" => "Truncated Byte",
        "patternInfo" => "Valid%20prefix%E2%80"
      })
    }

    out = {}
    cases.each do |key, doc|
      CatalogPageMetadata.apply(doc)
      out[key] = {
        "title" => doc.data["title"],
        "description" => doc.data["description"],
        "image" => doc.data["image"],
        "valid_utf8" => doc.data["description"].nil? ? true : doc.data["description"].valid_encoding?
      }
    end

    puts JSON.generate(out)
  `);

  assert.equal(results.encoded.title, 'SmartNote');
  assert.equal(results.encoded.description, 'A "quoted" design \u00a0note\nLine 2');

  assert.equal(results.encoded.image, '/assets/images/logos/meshery-gradient.png');
  assert.equal(results.explicit_description.image, '/assets/images/custom.png');
  assert.equal(results.explicit_description_svg.image, '/assets/images/logos/meshery-gradient.png');
  assert.equal(results.explicit_description_svg.description, 'Explicit summary');
  assert.equal(results.non_catalog.image, '/assets/images/kubernetes.svg');
  assert.equal(results.empty_quotes.image, null);

  assert.equal(results.empty_quotes.title, 'Empty Placeholder');
  assert.equal(results.empty_quotes.description, null);

  assert.equal(results.encoded_empty_quotes.title, 'Encoded Placeholder');
  assert.equal(results.encoded_empty_quotes.description, null);

  assert.equal(results.explicit_description.description, 'Explicit summary');
  assert.equal(results.missing_name.title, null);
  assert.equal(results.missing_name.description, 'Valid description');

  assert.equal(results.non_catalog.title, null);
  assert.equal(results.non_catalog.description, null);

  assert.equal(results.invalid_utf8.valid_utf8, true);
  assert.ok(results.invalid_utf8.description.startsWith('Valid prefix'));
});

test('rendered header include emits a single escaped meta description and social metadata via jekyll-seo-tag', { skip: !hasJekyllGems }, () => {
  const results = runRubyJson(`
    require "json"
    require "jekyll"
    require "jekyll-seo-tag"
    require "jekyll-feed"
    require ${JSON.stringify(pluginPath)}

    config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    catalog_col = Jekyll::Collection.new(site, "catalog")

    header_path = File.join(${JSON.stringify(repoRoot)}, "_includes", "header.html")
    template = site.liquid_renderer.file(header_path).parse(File.read(header_path, encoding: "UTF-8"))

    render_head = lambda do |collection, data, rel_path|
      doc = Jekyll::Document.new(File.join(${JSON.stringify(repoRoot)}, rel_path), :site => site, :collection => collection)
      doc.merge_data!(data)
      Jekyll::Hooks.trigger(:documents, :pre_render, doc)

      registers = { :site => site, :page => doc.to_liquid }
      payload = site.site_payload.merge("page" => doc.to_liquid)
      template.render!(payload, :registers => registers)
    end

    pages_col = Jekyll::Collection.new(site, "pages")
    output = {
      "quoted" => render_head.call(
        catalog_col,
        { "name" => "voting_app", "patternInfo" => "A deployment of voting app, the \\"voting_app\\" design runs cleanly.\\n" },
        "collections/_catalog/deployment/quoted.md"
      ),
      "html_and_encoded" => render_head.call(
        catalog_col,
        { "name" => "Edge Relationship", "patternInfo" => "Overview%20text.%0A%0A%3Cstrong%3EHow%20to%20create%3F%3C%2Fstrong%3E%0A%0A1.%20Step%20one." },
        "collections/_catalog/deployment/html-encoded.md"
      ),
      "placeholder_empty" => render_head.call(
        catalog_col,
        { "name" => "Kubernetes Engine Training Example", "patternInfo" => "\\"\\"\\n" },
        "collections/_catalog/deployment/empty-placeholder.md"
      ),
      "regular_page" => render_head.call(
        pages_col,
        { "title" => "Extensions", "url" => "/extensions/" },
        "collections/_pages/extensions.html"
      )
    }

    puts JSON.generate(output)
  `);

  const quotedHead = results.quoted.split('</head>')[0];
  const quotedMetas = quotedHead.match(/<meta\s+name="description"\s+content="([^"]*)"/gi) || [];
  assert.equal(quotedMetas.length, 1);
  assert.ok(!quotedHead.includes('the "voting_app"'));
  assert.match(quotedHead, /<meta\s+name="twitter:description"\s+property="og:description"\s+content="[^"]*voting_app[^"]*"/i);
  assert.match(quotedHead, /<!-- Google Tag Manager -->\s*<script>\(function/);
  const ldScripts = [...quotedHead.matchAll(/<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/g)];
  assert.ok(ldScripts.some((match) => JSON.parse(match[1]).description?.includes('voting_app')));

  const htmlHead = results.html_and_encoded.split('</head>')[0];
  const htmlMetas = htmlHead.match(/<meta\s+name="description"\s+content="([^"]*)"/gi) || [];
  assert.equal(htmlMetas.length, 1);
  const htmlDesc = htmlMetas[0].match(/content="([^"]*)"/)[1];
  assert.ok(!htmlDesc.includes('<strong>'));
  assert.ok(!htmlDesc.includes('\n'));
  assert.ok(htmlDesc.includes('How to create?'));

  const emptyHead = results.placeholder_empty.split('</head>')[0];
  const emptyMetas = emptyHead.match(/<meta\s+name="description"\s+content="([^"]*)"/gi) || [];
  assert.equal(emptyMetas.length, 1);
  assert.equal(
    emptyMetas[0].match(/content="([^"]*)"/)[1],
    'The extensible cloud native manager. Confidently wrangle cloud native infrastructure with Meshery.'
  );
  assert.match(
    emptyHead,
    /<meta\s+name="twitter:description"\s+property="og:description"\s+content="The extensible cloud native manager\./i
  );

  const regularHead = results.regular_page.split('</head>')[0];
  const regularMetas = regularHead.match(/<meta\s+name="description"\s+content="([^"]*)"/gi) || [];
  assert.equal(regularMetas.length, 1);
});
