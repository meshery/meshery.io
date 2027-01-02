'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const template = fs.readFileSync(
  path.join(repoRoot, '_includes', 'partials', 'individual-component.html'),
  'utf8'
);
const safeMarkdownPlugin = path.join(repoRoot, '_plugins', 'safe_markdown.rb');

const liquid = new Liquid({
  root: path.join(repoRoot, '_includes'),
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});

liquid.registerFilter('relative_url', (url) => url);
liquid.registerFilter('url_decode', (str) => decodeURIComponent(String(str || '').replace(/\+/g, ' ')));
function markdownify(str) {
  const text = String(str || '');
  const lines = text.split(/\n/);
  const out = [];
  let para = [];
  const flush = () => {
    if (para.length) {
      out.push('<p>' + para.join('\n') + '</p>');
      para = [];
    }
  };
  for (const line of lines) {
    const m = line.match(/^(#{1,6})\s+(.*)$/);
    if (m) {
      flush();
      const level = m[1].length;
      out.push(`<h${level}>${m[2]}</h${level}>`);
      continue;
    }
    if (line.trim() === '') {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out.join('\n')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1">')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}
liquid.registerFilter('markdownify', markdownify);

// Mirrors _plugins/safe_markdown.rb#safe_url?: kramdown does not block unsafe
// URL schemes, so href/src are validated after Markdown conversion.
function safeUrl(value, tag) {
  const url = String(value ?? '').trim();
  if (url === '') return true;
  if (/[\u0000-\u0020\u007f\\]/.test(url)) return false;
  if (url.startsWith('//')) return false;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  if (!scheme) return true;
  const allowed = tag === 'a' ? ['http', 'https', 'mailto'] : ['http', 'https'];
  return allowed.includes(scheme[1].toLowerCase());
}
liquid.registerFilter('safe_markdownify', (str) => {
  return markdownify(str)
    .replace(/<a\s+href="([^"]*)"/g, (match, url) =>
      safeUrl(url, 'a') ? match : '<a')
    .replace(/<img\s+src="([^"]*)"\s+alt="([^"]*)">/g, (match, url, alt) =>
      safeUrl(url, 'img') ? match : `<img alt="${alt}">`);
});

function renderComponent(page) {
  return liquid.parseAndRenderSync(template, {
    page: {
      patternId: 'test-id',
      name: 'Test Design',
      compatibility: [],
      ...page,
    },
    site: {
      models: [],
      'custom-models': [],
      catalog: [],
      baseurl: '',
    },
  });
}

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
const hasRubySanitizerDeps =
  hasRuby &&
  spawnSync('ruby', ['-'], {
    cwd: repoRoot,
    env: rubyEnv,
    input: 'require "liquid"; require "kramdown"; require "kramdown-parser-gfm"; require "nokogiri"; require "rouge"; require "cgi"',
    encoding: 'utf8',
  }).status === 0;

test('escapes URL-decoded angle-bracketed text and HTML payloads in descriptions and caveats', () => {
  const html = renderComponent({
    patternInfo: 'Deploy%20%3Cscript%3Ealert(1)%3C%2Fscript%3E%20safely',
    patternCaveats: 'HPA%20will%20report%20%3Cunknown%3E%20metrics%20%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
  });

  assert.match(html, /Deploy &lt;script&gt;alert\(1\)&lt;\/script&gt; safely/);
  assert.match(html, /HPA will report &lt;unknown&gt; metrics &lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
});

test('renders ordinary URL-decoded descriptions and caveats normally', () => {
  const html = renderComponent({
    patternInfo: 'Standard%20Kubernetes%20deployment%20pattern.',
    patternCaveats: 'Requires%20metrics-server%20installed.',
  });

  assert.match(html, /<div class="pre-white-space">[\s\S]*Standard Kubernetes deployment pattern\.[\s\S]*<\/div>/);
  assert.match(html, /<div class="pre-white-space">[\s\S]*Requires metrics-server installed\.[\s\S]*<\/div>/);
  assert.doesNotMatch(html, /<p class="pre-white-space">Standard Kubernetes deployment pattern\.<\/p>/);
});

test('renders markdown in descriptions and caveats on design pages', () => {
  const info = encodeURIComponent([
    '### Case 1: Dynamic PVC',
    '',
    '**Label:**',
    'Use `storageClassName`.',
    '',
    '[Docs](https://kubernetes.io/docs/)',
  ].join('\n'));
  const html = renderComponent({
    patternInfo: info,
    patternCaveats: 'Use%20**carefully**%20with%20%60kubectl%60.',
  });

  assert.match(html, /<div class="pre-white-space">[\s\S]*<h3>Case 1: Dynamic PVC<\/h3>/);
  assert.match(html, /<strong>Label:<\/strong>/);
  assert.match(html, /<code>storageClassName<\/code>/);
  assert.match(html, /<a href="https:\/\/kubernetes\.io\/docs\/">Docs<\/a>/);
  assert.match(html, /<div class="pre-white-space">[\s\S]*<strong>carefully<\/strong>[\s\S]*<code>kubectl<\/code>/);
  assert.doesNotMatch(html, /### Case 1/);
  assert.doesNotMatch(html, /\*\*Label:\*\*/);
});

test('keeps plain-text line breaks in descriptions and caveats', () => {
  const html = renderComponent({
    patternInfo: 'Line%20one%0ALine%20two',
    patternCaveats: 'First%0ASecond',
  });

  assert.match(html, /Line one\nLine two/);
  assert.match(html, /First\nSecond/);
});

test('preserves quotes inside inline code without showing HTML entities', () => {
  const html = renderComponent({
    patternInfo: 'Use%20%60%22my-value%22%60%20here',
    patternCaveats: 'Also%20%60%27single%27%60',
  });

  assert.match(html, /<code>(?:&quot;|&#34;|")my-value(?:&quot;|&#34;|")<\/code>/);
  assert.match(html, /<code>(?:&#39;|&apos;|')single(?:&#39;|&apos;|')<\/code>/);
  assert.doesNotMatch(html, /&amp;quot;|&amp;#39;|&amp;#34;|&amp;apos;/);
});

test('drops unsafe Markdown link/image schemes while allowing external https images', () => {
  const html = renderComponent({
    patternInfo: encodeURIComponent([
      '[script](javascript:alert(1))',
      '[data](data:text/html,<script>alert(1)</script>)',
      '![embed](javascript:alert(2))',
      '[ok](https://example.com/docs)',
      '[rel](docs/page)',
      '![ext](https://example.com/diagram.png)',
    ].join('\n')),
    patternCaveats: encodeURIComponent('[bad](JaVaScRiPt:alert(3)) ![safe](https://example.com/a.png)'),
  });

  assert.doesNotMatch(html, /href="(?:javascript|data|JaVaScRiPt):/i);
  assert.doesNotMatch(html, /src="javascript:/i);
  assert.match(html, /<a>script<\/a>/);
  assert.match(html, /<a>data<\/a>/);
  assert.match(html, /<img alt="embed">/);
  assert.match(html, /<a href="https:\/\/example\.com\/docs">ok<\/a>/);
  assert.match(html, /<a href="docs\/page">rel<\/a>/);
  assert.match(html, /<img src="https:\/\/example\.com\/diagram\.png" alt="ext">/);
  assert.match(html, /<a>bad<\/a>/);
  assert.match(html, /<img src="https:\/\/example\.com\/a\.png" alt="safe">/);
});

function runRubySanitizer(body) {
  const result = spawnSync('ruby', ['-'], {
    cwd: repoRoot,
    env: rubyEnv,
    encoding: 'utf8',
    input: `
      require "cgi"
      require "json"
      require "liquid"
      require "kramdown"
      require "kramdown-parser-gfm"
      require "nokogiri"
      require "rouge"
      require ${JSON.stringify(safeMarkdownPlugin)}

      ${body}
    `,
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `ruby exited with ${result.status}: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

test('safe_markdownify registers publicly with Ruby Liquid and strips javascript:/data: URLs', { skip: !hasRubySanitizerDeps }, () => {
  const html = JSON.parse(runRubySanitizer(`
    raise "safe_markdownify must be a public instance method" unless
      SafeMarkdownFilter.public_instance_methods(false).include?(:safe_markdownify)
    raise "safe_url? must remain private" if
      SafeMarkdownFilter.public_instance_methods(false).include?(:safe_url?)

    tpl = Liquid::Template.parse("{{ x | safe_markdownify }}")
    raw = [
      "[x](javascript:alert(1))",
      "[x](JaVaScRiPt:alert(1))",
      "[x](java\\nscript:alert(1))",
      "[x](data:text/html,<script>alert(1)</script>)",
      "![img](javascript:alert(2))",
      "[ok](https://example.com/docs) [rel](/catalog/a) [rel2](docs/page)",
      "![ext](https://example.com/a.png)",
      "Use \`storageClassName\` here"
    ].map { |s| CGI.escapeHTML(s) }.join("\\n\\n")

    puts JSON.generate(tpl.render({ "x" => raw }, :strict_filters => true))
  `));

  assert.doesNotMatch(html, /href="(?:javascript|data|JaVaScRiPt):/i);
  assert.doesNotMatch(html, /src="javascript:/i);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /<a>x<\/a>/);
  assert.match(html, /<img alt="img">/);
  assert.match(html, /<a href="https:\/\/example\.com\/docs">ok<\/a>/);
  assert.match(html, /<a href="\/catalog\/a">rel<\/a>/);
  assert.match(html, /<a href="docs\/page">rel2<\/a>/);
  assert.match(html, /<img src="https:\/\/example\.com\/a\.png" alt="ext">/);
  assert.match(html, /<code>storageClassName<\/code>/);
});

test('description and caveat calls render quoted code without double-encoded entities through the Ruby filter', { skip: !hasRubySanitizerDeps }, () => {
  assert.match(template, /\{\{ info \| url_decode \| escape \| safe_markdownify \}\}/);
  assert.match(template, /\{\{ caveats \| url_decode \| escape \| safe_markdownify \}\}/);

  const [info, caveats] = JSON.parse(runRubySanitizer(`
    tpl = Liquid::Template.parse("{{ x | safe_markdownify }}")
    # Mirror url_decode | escape on the encoded field values from the template.
    render_field = lambda do |encoded|
      tpl.render({ "x" => CGI.escapeHTML(CGI.unescape(encoded)) }, :strict_filters => true)
    end
    info = render_field.call(CGI.escape(%q{Use \`"my-value"\` and \`<script>\` here}))
    caveats = render_field.call(CGI.escape(%q{Also \`'single'\` and \`"double"\`}))
    puts JSON.generate([info, caveats])
  `));

  assert.match(info, /<code>"my-value"<\/code>/);
  assert.match(info, /<code>&lt;script&gt;<\/code>/);
  assert.match(caveats, /<code>'single'<\/code>/);
  assert.match(caveats, /<code>"double"<\/code>/);
  assert.doesNotMatch(info + caveats, /&amp;quot;|&amp;#39;|&amp;lt;|&amp;gt;/);
  assert.doesNotMatch(info + caveats, /<script>/);
});

test('safe_markdownify Ruby filter retains tables, heading IDs, and fenced code', { skip: !hasRubySanitizerDeps }, () => {
  const html = JSON.parse(runRubySanitizer(`
    tpl = Liquid::Template.parse("{{ x | safe_markdownify }}")
    source = [
      "## Usage",
      "",
      "[usage](#usage)",
      "",
      "| Key | Value |",
      "| --- | --- |",
      "| storageClassName | standard |",
      "",
      "\`\`\`yaml",
      'apiVersion: "v1"',
      "\`\`\`"
    ].join("\\n")
    puts JSON.generate(tpl.render({ "x" => CGI.escapeHTML(source) }, :strict_filters => true))
  `));

  assert.match(html, /<h2 id="usage">Usage<\/h2>/);
  assert.match(html, /<a href="#usage">usage<\/a>/);
  assert.match(html, /<table>[\s\S]*<thead>[\s\S]*<tbody>[\s\S]*<\/table>/);
  assert.match(html, /<th>Key<\/th>/);
  assert.match(html, /<th>Value<\/th>/);
  assert.match(html, /<td>storageClassName<\/td>/);
  assert.match(html, /<td>standard<\/td>/);
  assert.match(html, /<pre><code>apiVersion: "v1"\n<\/code><\/pre>/);
  assert.doesNotMatch(html, /highlighter-rouge/);
});
