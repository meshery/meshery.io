'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
// The plugin uses the other names of models from related_designs.rb.
const plugins = ['design_technologies.rb', 'related_designs.rb'].map((name) => path.join('_plugins', name));

function buildRubyEnv() {
  const bundleBase = path.join(repoRoot, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  // Force UTF-8 so the files are read the same way in every locale.
  return { ...process.env, GEM_PATH: gemPath, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
}

const rubyEnv = buildRubyEnv();

function runRuby(script) {
  return spawnSync('ruby', ['-'], { cwd: repoRoot, env: rubyEnv, input: script, encoding: 'utf8' });
}

const hasJekyll = runRuby('require "jekyll"').status === 0;

// Newer design files name the model in "modelReference", older ones in "model".
const component = (name) => ({ modelReference: { name } });
const olderComponent = (name) => ({ model: { name } });
const designFile = (...components) => JSON.stringify({ components });

// Each design has the list from Meshery Cloud and the text of its design file.
const designs = {
  'wrong-tag': {
    compatibility: ['aws-ec2-controller'],
    file: designFile(component('meshery-core'), component('meshery-core'), component('kubernetes')),
  },
  'older-file': {
    compatibility: ['Kubernetes'],
    file: designFile(
      olderComponent('kubernetes'),
      olderComponent('istio-base'),
      olderComponent('aws'),
      olderComponent('aws'),
      olderComponent('meshery-shapes'),
      olderComponent('no-page')
    ),
  },
  'names-not-slugs': {
    compatibility: [],
    file: designFile(component('Kubernetes'), component('AWS'), component('Istio Base'), component('Istio')),
  },
  'two-names': {
    compatibility: ['Istio', 'Kubernetes'],
    file: designFile(component('kubernetes'), component('istio-base')),
  },
  'custom-model': { compatibility: [], file: designFile(component('my-model')) },
  'yaml-file': {
    compatibility: null,
    file: 'updated: 2026-01-02\ncomponents:\n  - modelReference:\n      name: kubernetes\n',
  },
  'odd-components': {
    compatibility: ['aws'],
    file: JSON.stringify({ components: [null, 'text', {}, { model: 'aws' }, { model: { name: '' } }] }),
  },
  'broken-file': { compatibility: ['aws'], file: '{"components": [' },
  'missing-file': { compatibility: ['aws'] },
  'missing-version': { compatibility: ['aws'], version: null },
};

// Builds a small site with the real plugin and the real templates.
function buildSite(t) {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'design-technologies-'));
  t.after(() => fs.rmSync(source, { recursive: true, force: true }));
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(source, file)), { recursive: true });
    fs.writeFileSync(path.join(source, file), text);
  };

  fs.cpSync(path.join(repoRoot, '_includes'), path.join(source, '_includes'), { recursive: true });
  for (const plugin of plugins) {
    const file = path.join(repoRoot, plugin);
    if (fs.existsSync(file)) write(plugin, fs.readFileSync(file));
  }
  write('_layouts/item.html', '{% include partials/individual-component.html %}');
  write('designs.html', '---\n---\n{% assign designs = site.catalog %}{% include catalog-store.html %}');

  for (const model of ['aws', 'aws-ec2-controller', 'istio-base', 'kubernetes', 'meshery-core']) {
    write(`_models/${model}/${model}.md`, `---\nname: ${model}\npermalink: /catalog/models/${model}\n---\n`);
  }
  write('_custom-models/my-model.md', '---\nname: My Model\npermalink: /catalog/models/my-model\n---\n');

  for (const [patternId, { compatibility, file, version = '0.0.1' }] of Object.entries(designs)) {
    const permalink = `/catalog/deployment/${patternId}.html`;
    const data = { layout: 'item', patternId, name: patternId, type: 'deployment', compatibility, permalink };
    if (version) data.publishedVersion = version;
    write(`_catalog/${patternId}.md`, `---\n${JSON.stringify(data)}\n---\n`);
    if (file) write(`catalog/${patternId}/${version}/design.yml`, file);
  }

  const result = runRuby(`
    require "json"
    require "jekyll"
    config = Jekyll.configuration(
      "source" => ${JSON.stringify(source)},
      "destination" => ${JSON.stringify(path.join(source, '_site'))},
      "collections" => %w[catalog models custom-models].to_h { |label| [label, { "output" => true }] },
      "disable_disk_cache" => true
    )
    site = Jekyll::Site.new(config)
    site.process
    puts JSON.generate(
      "list" => site.pages.find { |page| page.name == "designs.html" }.output,
      "pages" => site.collections["catalog"].docs.to_h { |doc| [doc.data["patternId"], doc.output] }
    )
  `);
  assert.equal(result.status, 0, `ruby exited with ${result.status}: ${result.stderr || result.stdout}`);
  return { ...JSON.parse(result.stdout.trim().split('\n').pop()), warnings: result.stderr };
}

test('the catalog lists the models that a design is built from', { skip: !hasJekyll }, (t) => {
  const { list, pages, warnings } = buildSite(t);

  const cards = Object.fromEntries(
    list
      .split('<li class="cstore-card"')
      .slice(1)
      .map((html) => [html.match(/data-design-id="([^"]*)"/)[1], html])
  );
  const filter = (id) => cards[id].match(/data-tech="([^"]*)"/)[1].split('|').filter(Boolean);
  const search = (id) => cards[id].match(/data-text="([^"]*)"/)[1];
  const chips = (id) =>
    [...cards[id].match(/<ul class="cstore-chips"[^>]*>([\s\S]*?)<\/ul>/)[1].matchAll(/<li>(.*?)<\/li>/g)].map(
      ([, text]) => text
    );
  const modelLinks = (id) =>
    [...pages[id].match(/<p>MODELS<\/p>\s*<div>([\s\S]*?)<\/div>/)[1].matchAll(/href="([^"]*)"/g)].map(([, href]) =>
      href.replace('/catalog/models/', '')
    );

  // The list from Meshery Cloud stays first, then the missing models follow, the most used ones first.
  const expected = {
    'wrong-tag': ['aws-ec2-controller', 'kubernetes'],
    'older-file': ['kubernetes', 'aws', 'istio-base'],
    'names-not-slugs': ['istio-base', 'aws', 'kubernetes'],
    'two-names': ['istio-base', 'kubernetes'],
    'custom-model': ['my-model'],
    'yaml-file': ['kubernetes'],
    'odd-components': ['aws'],
    'broken-file': ['aws'],
    'missing-file': ['aws'],
    'missing-version': ['aws'],
  };
  for (const [id, technologies] of Object.entries(expected)) {
    assert.deepEqual(filter(id), technologies, `filter: ${id}`);
    assert.deepEqual(modelLinks(id), technologies, `"Models" field: ${id}`);
    for (const technology of technologies) assert.ok(search(id).includes(technology), `search: ${id}`);
  }
  assert.deepEqual(chips('wrong-tag'), ['aws-ec2-controller', 'kubernetes']);
  assert.deepEqual(chips('older-file'), ['Kubernetes', 'aws', 'istio-base']);
  assert.deepEqual(chips('two-names'), ['istio-base', 'Kubernetes']);

  // The "Compatibility" section still shows only the list from Meshery Cloud.
  const compatibility = (id) =>
    pages[id].match(/<h3>Compatibility:<\/h3>([\s\S]*?)<div class="modal-image-container">/)[1];
  assert.match(compatibility('wrong-tag'), /alt="aws-ec2-controller"/);
  assert.doesNotMatch(compatibility('wrong-tag'), /alt="kubernetes"/);
  assert.match(compatibility('two-names'), /alt="Istio"/);

  // A file that cannot be read is reported, and the build goes on.
  for (const id of ['broken-file', 'missing-file', 'missing-version']) {
    assert.match(warnings, new RegExp(`Design Technologies: .*${id}`));
  }
  assert.doesNotMatch(warnings, /Design Technologies: .*(wrong-tag|older-file|names-not-slugs|two-names|custom-model|yaml-file|odd-components)/);
});
