'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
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
  engine.registerFilter('relative_url', (val) => String(val || ''));
  engine.registerFilter('uri_escape', (val) => encodeURIComponent(String(val || '')));
  engine.registerFilter('slugify', (val) =>
    String(val || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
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

test('individual-component removes stray backtick and wraps snapshot preview in a keyboard button', () => {
  const raw = read('_includes', 'partials', 'individual-component.html');
  assert.doesNotMatch(raw, /`\s*$/);

  const html = liquid.parseAndRenderSync(raw, {
    page: {
      patternId: 'pat-1',
      name: 'Mesh "Design"',
      type: 'deployment',
      userId: 'u1',
      userName: 'Alice',
      publishedVersion: '1.0.0',
      patternInfo: 'Info',
      patternCaveats: 'Caveat',
      compatibility: [],
      URL: 'https://meshery.io/d.yml',
      downloadLink: 'pat-1/design.yml',
    },
    site: { baseurl: '', models: [], 'custom-models': [], catalog: [] },
  });

  assert.match(html, /<button type="button" class="pattern-snapshot-btn"/);
  assert.match(html, /aria-label="View full screen preview of Mesh (?:&quot;|&#34;)Design(?:&quot;|&#34;) snapshot"/);
  assert.match(html, /onerror="this\.onerror=null;/);
  assert.doesNotMatch(html, /<img[^>]*onclick=/);
});

test('copy-and-download blocks downloadLink traversal, avoids nested anchor buttons, and disables fallback buttons', () => {
  const tpl = read('_includes', 'copy-and-download.html');

  const traversalHtml = liquid.parseAndRenderSync(tpl, {
    pattern: {
      patternId: 'id-1',
      name: '../evil/name',
      publishedVersion: '0.0.1',
      downloadLink: '../../etc/passwd',
      URL: 'https://meshery.io/catalog/id-1/design.yml',
      filterInfo: true,
    },
    site: { baseurl: '' },
  });
  assert.doesNotMatch(traversalHtml, /etc\/passwd/);
  assert.match(traversalHtml, /<button type="button" class="import-disabled" disabled>Download<\/button>/);
  assert.match(traversalHtml, /mode=design&amp;type=catalog&amp;id=id-1/);
  assert.doesNotMatch(traversalHtml, /<a\b[^>]*>\s*<button\b/);
  assert.doesNotMatch(traversalHtml, /id="copy-url"/);

  const validHtml = liquid.parseAndRenderSync(tpl, {
    pattern: {
      patternId: 'id-2',
      name: 'Valid Filter',
      publishedVersion: '0.0.1',
      downloadLink: 'filter.yml',
      URL: 'https://meshery.io/catalog/filter.yml',
      filterInfo: true,
    },
    site: { baseurl: '' },
  });
  assert.match(validHtml, /href="\/catalog\/filter\.yml"/);
  assert.match(validHtml, /download="valid-filter\.yml"/);
  assert.match(validHtml, /onclick="sendCloudTelemetry\(this\)"/);

  const missingHtml = liquid.parseAndRenderSync(tpl, {
    pattern: { name: 'Incomplete' },
    site: { baseurl: '' },
  });
  assert.match(missingHtml, /<button type="button" class="import-disabled" disabled>Download<\/button>/);
  assert.match(missingHtml, /<button type="button" class="import-disabled" disabled>Copy URL<\/button>/);
});

test('sendCloudTelemetry uses the clicked trigger button before falling back to #resourceDownloadBtn', () => {
  const tpl = read('_includes', 'copy-and-download.html');
  const scriptMatch = tpl.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  const calls = [];
  const ctx = {
    document: {
      getElementById: () => ({ dataset: { patternid: 'first-in-dom' } }),
    },
    fetch: (url) => calls.push(url),
    encodeURIComponent,
  };

  vm.runInNewContext(scriptMatch[1], ctx);
  ctx.sendCloudTelemetry({ dataset: { patternid: 'clicked/card 2' } });
  ctx.sendCloudTelemetry();

  assert.deepEqual(calls, [
    'https://cloud.meshery.io/api/content/patterns/download/clicked%2Fcard%202',
    'https://cloud.meshery.io/api/content/patterns/download/first-in-dom',
  ]);
});

test('related-patterns and mini-card escape metadata, encode IDs, block javascript URLs, and match Jekyll 4.4.1', { skip: !hasJekyll }, () => {
  const tpl = read('_includes', 'related-patterns.html');
  const catalog = [
    { type: 'deployment', patternId: 'cur-1', name: 'Current', url: '/catalog/cur' },
    { type: 'deployment', patternId: 'bad-1', name: 'Evil', url: 'javascript:alert(1)' },
    {
      type: 'deployment',
      patternId: 'peer/1?x=2',
      name: 'Peer <img src=x onerror=alert(1)>',
      url: '/catalog/deployment/peer',
    },
  ];
  const html = liquid.parseAndRenderSync(tpl, {
    pattern: catalog[0],
    site: { baseurl: '', catalog },
  });

  assert.doesNotMatch(html, /javascript:alert\(1\)/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.match(html, /href="\/catalog\/deployment\/peer"/);
  assert.match(html, /peer%2F1%3Fx%3D2-light\.png/);
  assert.match(html, /alt="Peer &lt;img src=x onerror=alert\(1\)&gt;"/);
  assert.match(html, /onerror="this\.onerror=null;/);

  const rubyProgram = `
    require "json"
    require "jekyll"

    payload = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => payload["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("related-patterns.html").parse(payload["tpl"])
    out = parsed.render!(
      { "site" => { "baseurl" => "", "catalog" => payload["catalog"] }, "pattern" => payload["pattern"] },
      :registers => { :site => site },
      :strict_filters => true
    )
    print out
  `;
  const res = spawnSync('ruby', ['-e', rubyProgram], {
    cwd: root,
    env: rubyEnv,
    input: JSON.stringify({ root, tpl, catalog, pattern: catalog[0] }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.doesNotMatch(res.stdout, /javascript:alert\(1\)/);
  assert.match(res.stdout, /href="\/catalog\/deployment\/peer"/);
  assert.match(res.stdout, /&lt;img src=x onerror=alert\(1\)&gt;/);
});
