'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const includesDir = path.join(root, '_includes');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

function createLiquid() {
  const engine = new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });
  engine.registerFilter('relative_url', (url) => url);
  engine.registerFilter('jsonify', (val) => JSON.stringify(val));
  return engine;
}

const liquid = createLiquid();

function buildRubyEnv() {
  const bundleBase = path.join(root, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  return { ...process.env, GEM_PATH: gemPath };
}

const rubyEnv = buildRubyEnv();
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
const hasJekyll =
  hasRuby &&
  spawnSync('ruby', ['-e', 'require "jekyll"; require "json"'], {
    cwd: root,
    env: rubyEnv,
    encoding: 'utf8',
  }).status === 0;

test('models and filters pages omit unused inline jsonify script dumps', () => {
  const modelsPage = read('collections', '_pages', 'models.html');
  const filtersPage = read('collections', '_pages', 'filters.html');

  assert.doesNotMatch(modelsPage, /var\s+models\s*=\s*\{\{[\s\S]*?jsonify/);
  assert.doesNotMatch(filtersPage, /var\s+filters\s*=\s*\{\{[\s\S]*?jsonify/);
});

test('dummy-filter escapes </script> inside serialized patterns JSON', () => {
  const tpl = read('_includes', 'dummy-filter.html');
  const payload = [{ name: 'Test</script><img src=x onerror=alert(1)>', filters: { type: 'Deployment', compatibility: [] } }];

  const html = liquid.parseAndRenderSync(tpl, {
    site: { baseurl: '', data: { patterns: payload } },
  });

  const match = html.match(/var allPatterns = (.*);/);
  assert.ok(match, 'allPatterns assignment should be rendered');
  assert.doesNotMatch(match[1], /<\/script>/i);
  assert.match(match[1], /<\\\/script>/i);
  assert.deepEqual(JSON.parse(match[1]), payload);
});

test('dummy-filter escaping matches Jekyll 4.4.1 jsonify output', { skip: !hasJekyll }, () => {
  const tpl = read('_includes', 'dummy-filter.html');
  const payload = [{ name: 'Breakout</script><svg onload=alert(1)>' }];
  const rubyProgram = `
    require "json"
    require "jekyll"

    data = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => data["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("dummy-filter.html").parse(data["tpl"])
    out = parsed.render!(
      { "site" => { "baseurl" => "", "data" => { "patterns" => data["payload"] } } },
      :registers => { :site => site },
      :strict_filters => true
    )
    print out
  `;

  const res = spawnSync('ruby', ['-e', rubyProgram], {
    cwd: root,
    env: rubyEnv,
    input: JSON.stringify({ root, tpl, payload }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);

  const match = res.stdout.match(/var allPatterns = (.*);/);
  assert.ok(match, 'allPatterns assignment should be rendered in Jekyll');
  assert.doesNotMatch(match[1], /<\/script>/i);
  assert.match(match[1], /<\\\/script>/i);
  assert.deepEqual(JSON.parse(match[1]), payload);
});

test('models page renders without inline models JSON under Jekyll', { skip: !hasJekyll }, () => {
  const raw = read('collections', '_pages', 'models.html').replace(/^---[\s\S]*?---\r?\n/, '');
  const models = Array.from({ length: 5 }, (_, i) => ({
    name: `Model ${i} </script>`,
    category: 'Platform',
    url: `/catalog/models/model-${i}`,
    colorIcon: `/assets/images/model-${i}.svg`,
    whiteIcon: `/assets/images/model-${i}-white.svg`,
  }));

  const rubyProgram = `
    require "json"
    require "jekyll"

    data = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => data["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("models.html").parse(data["tpl"])
    out = parsed.render!(
      {
        "site" => { "baseurl" => "", "models" => data["models"], "custom-models" => [] },
        "page" => { "url" => "/catalog/models/" },
      },
      :registers => { :site => site },
      :strict_filters => true
    )
    print out
  `;

  const res = spawnSync('ruby', ['-e', rubyProgram], {
    cwd: root,
    env: rubyEnv,
    input: JSON.stringify({ root, tpl: raw, models }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.doesNotMatch(res.stdout, /var\s+models\s*=/);
  assert.match(res.stdout, /id="models-tab"/);
  assert.match(res.stdout, /class="column column-lg patternCard models"/);
});
