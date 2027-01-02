'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { Liquid } = require('liquidjs');
const { rubySkipReason } = require('./helpers/ruby-version.cjs');

const repoRoot = path.join(__dirname, '..');
const pluginPath = path.join(repoRoot, '_plugins', 'related_designs.rb');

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

function runRubyJson(script) {
  const result = runRuby(script);
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `ruby exited with ${result.status}: ${result.stderr || result.stdout}`);
  return JSON.parse(result.stdout.trim());
}

const skipRuby = rubySkipReason();
const hasJekyll = !skipRuby && runRuby('require "jekyll"').status === 0;

// Returns the names of the related designs for each design.
function relatedNames(designs) {
  const names = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}

    Doc = Struct.new(:data, :url)
    docs = JSON.parse(${JSON.stringify(JSON.stringify(designs))}).map { |data| Doc.new(data, "/#{data["patternId"]}") }
    RelatedDesigns.apply(docs)
    puts JSON.generate(docs.map { |doc| doc.data["related_designs"].map { |design| design["name"] } })
  `);
  return Object.fromEntries(designs.map((design, index) => [design.patternId, names[index]]));
}

test('design pages show designs that share a model, not the first one of the category', { skip: !hasJekyll }, (t) => {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'related-designs-'));
  t.after(() => fs.rmSync(source, { recursive: true, force: true }));

  const designs = [
    ['1-cost', 'Cost Monitor', 'deployment', ['kubernetes']],
    ['2-mtls', 'Istio mTLS', 'deployment', ['istio-base', 'kubernetes']],
    ['3-gateway', 'Istio Gateway', 'traffic-management', ['istio-base']],
    ['4-wordpress', 'WordPress', 'deployment', ['Kubernetes', 'mysql-operator']],
    ['5-mysql', 'MySQL', 'workloads', ['mysql-operator']],
    ['6-untitled', 'Untitled Design', 'deployment', ['istio-base', 'mysql-operator']],
    ['7-redis', 'Redis & <b>Friends</b>', 'deployment', ['kubernetes']],
    ['8-nginx', 'Nginx', 'deployment', ['kubernetes']],
    ['9-chaos', 'Chaos', 'resiliency', ['chaos-mesh']],
  ];

  fs.cpSync(path.join(repoRoot, '_includes'), path.join(source, '_includes'), { recursive: true });
  fs.mkdirSync(path.join(source, '_plugins'));
  if (fs.existsSync(pluginPath)) fs.copyFileSync(pluginPath, path.join(source, '_plugins', 'related_designs.rb'));
  fs.mkdirSync(path.join(source, '_layouts'));
  fs.writeFileSync(path.join(source, '_layouts', 'item.html'), '{% include partials/individual-component.html %}');
  fs.mkdirSync(path.join(source, '_catalog'));
  for (const [patternId, name, type, compatibility] of designs) {
    const data = { layout: 'item', patternId, name, type, compatibility, permalink: `/catalog/${patternId}.html` };
    fs.writeFileSync(path.join(source, '_catalog', `${patternId}.md`), `---\n${JSON.stringify(data)}\n---\n`);
  }

  const pages = runRubyJson(`
    require "json"
    require "jekyll"
    config = Jekyll.configuration(
      "source" => ${JSON.stringify(source)},
      "destination" => ${JSON.stringify(path.join(source, '_site'))},
      "baseurl" => "/pr-preview/pr-1",
      "collections" => { "catalog" => { "output" => true } },
      "disable_disk_cache" => true,
      "quiet" => true
    )
    site = Jekyll::Site.new(config)
    site.process
    puts JSON.generate(site.collections["catalog"].docs.to_h { |doc| [doc.data["patternId"], doc.output] })
  `);

  const cards = Object.fromEntries(
    Object.entries(pages).map(([id, html]) => [
      id,
      [...html.matchAll(/<a [^>]*href="([^"]*)"[^>]*>\s*<div class="modal-card">[\s\S]*?<h5[^>]*>(.*?)<\/h5>/g)].map(
        ([, href, name]) => ({ href, name })
      ),
    ])
  );
  const first = (id) => cards[id][0]?.name;

  assert.equal(first('2-mtls'), 'Istio Gateway');
  assert.equal(first('3-gateway'), 'Istio mTLS');
  assert.equal(first('4-wordpress'), 'MySQL');
  assert.equal(first('5-mysql'), 'WordPress');

  // These three only share "kubernetes", so they are equally good matches.
  const firstOfCommon = ['1-cost', '7-redis', '8-nginx'].map(first);
  assert.equal(new Set(firstOfCommon).size, 3, `expected different suggestions, got: ${firstOfCommon.join(', ')}`);

  for (const [id, list] of Object.entries(cards)) {
    assert.ok(list.length <= 3, `${id} shows ${list.length} cards`);
    assert.ok(!list.some(({ name }) => name === 'Untitled Design'), `${id} suggests a design that the catalog hides`);
    assert.ok(!list.some(({ href }) => href.includes(id)), `${id} suggests itself`);
    for (const { href } of list) assert.match(href, /^\/pr-preview\/pr-1\/catalog\//);
  }

  assert.equal(first('1-cost'), 'Istio mTLS');
  assert.equal(cards['8-nginx'].length, 3);
  assert.match(pages['1-cost'], /Redis &amp; &lt;b&gt;Friends&lt;\/b&gt;/);

  assert.deepEqual(cards['9-chaos'], []);
  assert.doesNotMatch(pages['9-chaos'], /Related Designs/, 'no heading without cards');
});

test('related designs rank rare models first and skip copies and unlisted designs', { skip: skipRuby }, () => {
  const related = relatedNames([
    { patternId: 'a', name: 'Current', type: 'deployment', compatibility: ['kubernetes', ' Redis-Operator '] },
    { patternId: 'b', name: 'Kubernetes 1', type: 'deployment', compatibility: ['kubernetes'] },
    { patternId: 'c', name: 'Kubernetes 2', type: 'security', compatibility: ['kubernetes'] },
    { patternId: 'd', name: 'Redis', type: 'security', compatibility: ['redis-operator'] },
    { patternId: 'e', name: ' redis ', type: 'security', compatibility: ['redis-operator'] },
    { patternId: 'f', name: 'current', type: 'deployment', compatibility: ['kubernetes', 'redis-operator'] },
    { patternId: 'g', name: 'Soon', type: 'deployment', compatibility: ['redis-operator'], Status: 'ComingSoon' },
    { patternId: '', name: 'No ID', type: 'deployment', compatibility: ['redis-operator'] },
    { patternId: 'h', name: 'My Untitled Design 2', type: 'deployment', compatibility: ['redis-operator'] },
    { patternId: 'i', name: 'No models', type: 'deployment', compatibility: null },
    { patternId: 'j', name: 'Odd models', type: 'security', compatibility: [{ redis: 1 }, 7, ''] },
    { patternId: 'k', name: 'Kubernetes 3', type: 'scaling', compatibility: ['kubernetes'] },
  ]);

  assert.deepEqual(related.a, ['Redis', 'Kubernetes 1', 'Kubernetes 2']);
  // Without a shared model, the category decides.
  assert.deepEqual(related.i, ['Current', 'Kubernetes 1']);
  assert.deepEqual(related.j, ['Kubernetes 2', 'Redis']);
});

test('related designs treat other names of a model as the same model', { skip: skipRuby }, () => {
  const related = relatedNames([
    { patternId: 'a', name: 'Istio', type: 'deployment', compatibility: ['Istio'] },
    { patternId: 'b', name: 'Istio base', type: 'security', compatibility: ['istio-base'] },
    { patternId: 'c', name: 'Rate limit', type: 'scaling', compatibility: ['ISTIO RATE LIMIT OPERATOR'] },
    { patternId: 'd', name: 'Ratelimit', type: 'resiliency', compatibility: ['istio-ratelimit-operator'] },
  ]);

  assert.deepEqual(related, { a: ['Istio base'], b: ['Istio'], c: ['Ratelimit'], d: ['Rate limit'] });
});

test('related designs know the same model names as the compatibility list', { skip: skipRuby }, () => {
  const include = fs.readFileSync(path.join(repoRoot, '_includes', 'partials', 'compatibility-model.html'), 'utf8');
  const aliases = include.matchAll(/if item_slug == "([^"]+)" -%}\s*{%- assign model_slug = "([^"]+)"/g);
  const plugin = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}
    puts JSON.generate(RelatedDesigns::MODEL_ALIASES)
  `);

  assert.deepEqual(plugin, Object.fromEntries([...aliases].map(([, alias, slug]) => [alias, slug])));
});

test('related designs match categories in any case and ignore missing ones', { skip: skipRuby }, () => {
  const related = relatedNames([
    { patternId: 'a', name: 'Upper', type: 'Deployment', compatibility: ['istio-base'] },
    { patternId: 'b', name: 'Lower', type: ' deployment ', compatibility: ['redis-operator'] },
    { patternId: 'c', name: 'None', compatibility: ['mysql-operator'] },
    { patternId: 'd', name: 'Empty', type: '', compatibility: ['chaos-mesh'] },
    { patternId: 'e', name: 'Blank', type: ' ', compatibility: ['chaos-mesh'] },
  ]);

  // Blank and Empty share a model, so they stay related without a category.
  assert.deepEqual(related, { a: ['Lower'], b: ['Upper'], c: [], d: ['Blank'], e: ['Empty'] });
});

test('design cards escape the pattern ID', async () => {
  const engine = new Liquid({ root: path.join(repoRoot, '_includes'), jekyllInclude: true });
  engine.registerFilter('relative_url', (value) => value);
  const card = fs.readFileSync(path.join(repoRoot, '_includes', 'partials', 'mini-card.html'), 'utf8');

  // The card shows the third part of an ID, or the whole ID if it has no third part.
  for (const patternId of ['x9"><b>', 'one-two-x9"><b>-four']) {
    const html = await engine.parseAndRender(card, { pttrn: { name: 'Design', type: 'deployment', patternId } });
    assert.doesNotMatch(html, /x9"|<b>/, `unescaped ID in the card for ${patternId}`);
    assert.match(html, /design-assets\/.*x9%22%3E%3Cb%3E.*-light\.png/, 'the ID is URI-encoded in the image URL');
    assert.match(html, /<h6 class="modal-pattern-id">[\s\S]*x9&#34;&gt;&lt;b&gt;/, 'the ID is HTML-escaped in the text');
  }
});

test('related designs hide the same designs as the catalog list', { skip: skipRuby }, () => {
  const include = fs.readFileSync(path.join(repoRoot, '_includes', 'catalog-design-eligibility.html'), 'utf8');
  const [, fragments] = include.match(/assign hidden_name_fragments = "([^"]+)"/);
  const plugin = runRubyJson(`
    require "json"
    require ${JSON.stringify(pluginPath)}
    puts JSON.generate(RelatedDesigns::HIDDEN_NAME_FRAGMENTS)
  `);

  assert.deepEqual(plugin, fragments.split('|'));
});
