'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const includesDir = path.join(repoRoot, '_includes');
const layoutsDir = path.join(repoRoot, '_layouts');

function readRepoFile(...segments) {
  return fs.readFileSync(path.join(repoRoot, ...segments), 'utf8');
}

function createLiquid() {
  const engine = new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });

  engine.registerFilter('relative_url', (url) => url);
  engine.registerFilter('url_decode', (str) =>
    decodeURIComponent(String(str || '').replace(/\+/g, ' '))
  );
  const safeUriAscii = new Set(
    "!#$&'()*+,-./0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz~".split('')
  );
  engine.registerFilter('uri_escape', (str) =>
    String(str ?? '').replace(/%[0-9A-Fa-f]{2}|[^]/gu, (token) => {
      if (token.length === 3 && token[0] === '%') return token;
      const code = token.codePointAt(0);
      if (code < 0x80 && safeUriAscii.has(token)) return token;
      return Array.from(Buffer.from(token, 'utf8'), (b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
    })
  );
  engine.registerTag('seo', { parse() {}, render() { return ''; } });
  engine.registerTag('feed_meta', { parse() {}, render() { return ''; } });
  engine.registerFilter('slugify', (str) =>
    String(str ?? '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
  engine.registerFilter('markdownify', (str) => String(str ?? ''));
  engine.registerFilter('jsonify', (val) => JSON.stringify(val));
  engine.registerFilter('where', (items, key, value) =>
    Array.isArray(items) ? items.filter((item) => item && item[key] === value) : []
  );

  return engine;
}

const liquid = createLiquid();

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
    input: 'require "jekyll"; require "kramdown"; require "cgi"',
    encoding: 'utf8',
  }).status === 0;

function createMockElement(tagName) {
  return {
    tagName: String(tagName || 'div').toUpperCase(),
    id: '',
    className: '',
    href: '',
    src: '',
    alt: '',
    loading: '',
    decoding: '',
    style: {},
    attributes: {},
    children: [],
    _textContent: '',
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.children.indexOf(child);
      if (idx > -1) this.children.splice(idx, 1);
    },
    contains(child) {
      return this.children.includes(child);
    },
    click() {
      if (typeof this.onclick === 'function') this.onclick();
    },
    querySelectorAll() {
      return [];
    },
    get textContent() {
      return this._textContent;
    },
    set textContent(val) {
      this._textContent = String(val ?? '');
      if (val === '') this.children = [];
    },
  };
}

test('safe-url include allows only http(s) and single-slash relative URLs', () => {
  const tpl = readRepoFile('_includes', 'safe-url.html');
  const cases = [
    ['https://docs.meshery.io/guides', 'https://docs.meshery.io/guides'],
    ['http://meshery.io/catalog', 'http://meshery.io/catalog'],
    ['/extensions/kanvas', '/extensions/kanvas'],
    ['javascript:alert(1)', ''],
    ['  JaVaScRiPt:alert(1)', ''],
    ['data:text/html,<script>alert(1)</script>', ''],
    ['//evil.example/phish', ''],
    ['/\tevil.example/phish', ''],
    ['/\nevil.example/phish', ''],
    ['/\\evil.example/phish', ''],
    ['/path\\sub', ''],
    ['/ok/path\x00', ''],
    ['/ok/path\x7f', ''],
    ['https://docs.meshery.io/\tguides', ''],
    ['', ''],
  ];

  for (const [input, expected] of cases) {
    const out = liquid.parseAndRenderSync(tpl, { include: { url: input } }).trim();
    assert.equal(out, expected, `unexpected output for URL: ${input}`);
  }
});

test('discussion includes escape XSS payloads, URI-encode links, and reset stale authors', () => {
  const discussData = {
    users: [
      { id: 1, name: '<img src=x onerror=alert(1)>' },
    ],
    topic_list: {
      topics: [
        {
          id: '42" onclick="alert(1)',
          slug: 'bad slug?<script>',
          title: '<script>alert(91234)</script>Topic',
          created_at: '2026-12-01T00:00:00Z',
          views: 100,
          posters: [{ user_id: 1 }],
        },
        {
          id: 99,
          slug: 'orphan-topic',
          title: 'Safe Topic',
          created_at: '2026-12-02T00:00:00Z',
          views: 50,
          posters: [{ user_id: 999 }],
        },
      ],
    },
  };

  for (const file of ['popular-discuss-posts.html', 'related-discussion.html']) {
    const tpl = readRepoFile('_includes', file);
    const html = liquid.parseAndRenderSync(tpl, {
      include: { tag: 'meshery"><script>' },
      site: { data: { discuss: { meshery: discussData } } },
    });

    assert.doesNotMatch(html, /<script>alert\(91234\)<\/script>/);
    assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
    assert.match(html, /&lt;script&gt;alert\(91234\)&lt;\/script&gt;Topic/);
    assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
    assert.match(html, /https:\/\/discuss\.meshery\.io\/t\/bad%20slug\?%3Cscript%3E\/42%22%20onclick=%22alert\(1\)/);
    assert.match(html, /https:\/\/discuss\.meshery\.io\/t\/orphan-topic\/99/);

    const orphanBlock = html.slice(html.indexOf('Safe Topic'));
    assert.doesNotMatch(orphanBlock, /onerror=alert\(1\)/);
    assert.doesNotMatch(orphanBlock, /&lt;img/);
  }
});

test('catalog modal escapes HTML payloads in descriptions, metadata, and onclick patternId', () => {
  const tpl = readRepoFile('_includes', 'modal.html');
  const html = liquid.parseAndRenderSync(tpl, {
    pattern: {
      patternId: "id');alert(1);//",
      name: '<img src=x onerror=alert(1)>',
      type: 'deployment"><svg onload=alert(1)>',
      patternInfo: 'Info%20%3Cscript%3Ealert(91234)%3C%2Fscript%3E',
      patternCaveats: 'Caveat%20%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E',
      compatibility: [],
      URL: 'https://raw.githubusercontent.com/meshery/meshery.io/master/catalog/id/0.0.1/design.yml',
      downloadLink: 'id/design.yml',
    },
    site: { baseurl: '', models: [], 'custom-models': [], catalog: [] },
  });

  assert.doesNotMatch(html, /<script>alert\(91234\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<svg onload=alert\(1\)>/);
  assert.doesNotMatch(html, /toggleFullScreenImage\('id'\);alert\(1\)/);
  assert.match(html, /data-pattern-id="id&#39;\);alert\(1\);\/\/"/);
  assert.match(html, /onclick="toggleFullScreenImage\(this\.dataset\.patternId\)"/);
  assert.match(html, /class="internal-link"[^>]*alt=""/);
});

test('wasm catalog modal does not render orphan chip closing tag and card partials include alt and escaping', () => {
  const modalTpl = readRepoFile('_includes', 'modal.html');
  const modalHtml = liquid.parseAndRenderSync(modalTpl, {
    pattern: {
      patternId: 'wasm-1',
      name: 'Rate Limit Filter',
      type: 'deployment',
      filters: { type: 'wasm filter' },
      filterInfo: 'Limits%20requests',
      filterCaveats: 'None',
      compatibility: [],
      URL: 'https://meshery.io/filter.wasm',
      downloadLink: 'wasm-1/filter.wasm',
    },
    site: { baseurl: '', models: [], 'custom-models': [], catalog: [] },
  });

  const chipSection = modalHtml.slice(
    modalHtml.indexOf('<div class="chip chip-modal">'),
    modalHtml.indexOf('<button class="modal-close')
  );
  assert.equal((chipSection.match(/<a\b/g) || []).length, 1);
  assert.equal((chipSection.match(/<\/a>/g) || []).length, 1);
  assert.doesNotMatch(chipSection, /DEPLOYMENT/);

  const wasmCardTpl = readRepoFile('_includes', 'wasm-card.html');
  const wasmCardHtml = liquid.parseAndRenderSync(wasmCardTpl, {
    pattern: {
      patternId: 'id"><script>',
      filterId: 'MESHERY01<b>',
      name: 'WASM <img src=x>',
      url: '/catalog/wasm-1',
      filters: { type: 'wasm filter' },
    },
    site: { baseurl: '' },
  });
  assert.doesNotMatch(wasmCardHtml, /<img src=x>/);
  assert.match(wasmCardHtml, /alt="WASM &lt;img src=x&gt;"/);
  assert.match(wasmCardHtml, /class="wasm"[^>]*alt=""/);
  assert.match(wasmCardHtml, /this\.onerror=null;/);

  const modelCardTpl = readRepoFile('_includes', 'models', 'card.html');
  const modelCardHtml = liquid.parseAndRenderSync(modelCardTpl, {
    model: {
      name: 'Istio <svg>',
      category: 'Cloud Native <x>',
      url: '/catalog/models/istio',
      colorIcon: '/assets/images/meshery-color.svg',
      whiteIcon: '/assets/images/meshery-color.svg',
    },
    site: { baseurl: '' },
  });
  assert.doesNotMatch(modelCardHtml, /<svg>/);
  assert.match(modelCardHtml, /alt="Istio &lt;svg&gt;"/);
  assert.match(modelCardHtml, /this\.onerror=null;/);
});

test('catalog modal preserves Markdown while escaping raw HTML under Jekyll Liquid and Kramdown', { skip: !hasJekyllGems }, () => {
  const result = spawnSync(
    'ruby',
    ['-'],
    {
      cwd: repoRoot,
      env: rubyEnv,
      input: `
        require "jekyll"
        require "cgi"

        config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true)
        site = Jekyll::Site.new(config)
        site.reset

        modal_path = File.join(${JSON.stringify(includesDir)}, "modal.html")
        tpl = site.liquid_renderer.file(modal_path).parse(File.read(modal_path, encoding: "UTF-8"))
        pattern = {
          "patternId" => "abc'123",
          "name" => "Test <b>Design</b>",
          "type" => "deployment",
          "patternInfo" => CGI.escape("**Safe Bold** <script>alert(91234)</script>"),
          "patternCaveats" => CGI.escape("- line 1\\n- <img src=x onerror=alert(1)>"),
          "compatibility" => [],
          "URL" => "https://meshery.io/design.yml",
          "downloadLink" => "abc/design.yml",
          "publishedVersion" => "0.0.1"
        }
        payload = site.site_payload.merge("pattern" => pattern)
        puts tpl.render!(payload, :registers => { :site => site })
      `,
      encoding: 'utf8',
    }
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.match(result.stdout, /<strong>Safe Bold<\/strong>/);
  assert.doesNotMatch(result.stdout, /<script>alert\(91234\)<\/script>/);
  assert.doesNotMatch(result.stdout, /<img src=x onerror=alert\(1\)>/);
  assert.match(result.stdout, /&lt;script&gt;alert\(91234\)&lt;\/script&gt;/);
});

test('extension layout escapes HTML in info/caveats, preserves line breaks, and blocks javascript URLs', () => {
  const raw = readRepoFile('_layouts', 'single-page-extension.html');
  const body = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');

  const html = liquid.parseAndRenderSync(body, {
    page: {
      name: 'Kanvas"<script>',
      title: 'Kanvas"<img src=x>',
      whiteImage: '/assets/images/kanvas.svg',
      colorImage: '/assets/images/kanvas.svg',
      extensionInfo: 'Line1%0A%3Cscript%3Ealert(91234)%3C%2Fscript%3E',
      extensionCaveats: 'Feature%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E\\nNext',
      docsURL: 'javascript:alert(1)',
      URL: 'https://docs.kanvas.new',
    },
    site: { baseurl: '' },
  });

  assert.doesNotMatch(html, /<script>alert\(91234\)<\/script>/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;<br \/>Next/);
  assert.doesNotMatch(html, /href="javascript:alert\(1\)"/);
  assert.match(html, /href="https:\/\/docs\.kanvas\.new"/);
});

test('individual-component and copy-and-download escape userName, type, version, and block unsafe URLs', () => {
  const tpl = readRepoFile('_includes', 'partials', 'individual-component.html');
  const html = liquid.parseAndRenderSync(tpl, {
    page: {
      patternId: "pat'1",
      name: 'My "Design"',
      type: 'deployment<script>',
      userId: 'user/1"<>',
      userName: '<img src=x onerror=alert(1)>',
      publishedVersion: '1.0<svg>',
      patternInfo: 'Safe%20info',
      patternCaveats: 'Safe%20caveat',
      compatibility: [],
      URL: 'javascript:alert(1)',
      downloadLink: 'pat/design.yml',
    },
    site: { baseurl: '', models: [], 'custom-models': [], catalog: [] },
  });

  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<div class="category-tag">deployment<script><\/div>/);
  assert.doesNotMatch(html, /<div class="category-tag">1\.0<svg><\/div>/);
  const copyTooltipMatch = html.match(/<div class="btn-tooltip-grp">([\s\S]*?)<\/div>/);
  assert.ok(copyTooltipMatch);
  assert.doesNotMatch(copyTooltipMatch[1], /data-clipboard-text/);
  assert.doesNotMatch(copyTooltipMatch[1], /data-clipboard-target/);
  assert.match(copyTooltipMatch[1], /<button[^>]*disabled[^>]*>\s*Copy URL\s*<\/button>/);
  assert.match(html, /id="resourceDownloadBtn"[^>]*href="\/catalog\/pat(?:%27|&#39;)1\/1\.0%3Csvg%3E\/design\.yml"/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /href="https:\/\/cloud\.meshery\.io\/user\/user\/1%22%3C%3E"/);

  const copyDownloadTpl = readRepoFile('_includes', 'copy-and-download.html');
  const safeHtml = liquid.parseAndRenderSync(copyDownloadTpl, {
    pattern: {
      patternId: 123,
      name: 'Safe Design',
      publishedVersion: '0.0.1',
      downloadLink: '123/design.yml',
      URL: 'https://meshery.io/catalog/123/design.yml',
      filterInfo: false,
    },
    site: { baseurl: '' },
  });
  assert.match(safeHtml, /data-clipboard-text="https:\/\/meshery\.io\/catalog\/123\/design\.yml"/);
  assert.doesNotMatch(safeHtml, /<button[^>]*disabled/);
});

test('header.html JSON-LD safely serializes site url, title, and description and neutralizes </script>', () => {
  // Normalize legacy parenthesized conditions in header.html only for liquidjs,
  // which rejects parentheses around non-range expressions while Ruby Liquid allows them.
  const tpl = readRepoFile('_includes', 'header.html').replace(
    "(page_title_lc contains 'lfx') or (page_title_lc contains 'google summer of code')",
    "page_title_lc contains 'lfx' or page_title_lc contains 'google summer of code'"
  );
  const rendered = liquid.parseAndRenderSync(tpl, {
    page: { title: 'Test Page', url: '/test', layout: 'default' },
    site: {
      baseurl: '',
      url: 'https://meshery.io/</script>',
      title: 'Meshery "Cloud" </script><script>alert(1)</script>',
      description: 'Line 1 "quoted"\n</script>Line 2',
      data: { navigation: [] },
    },
  });

  const jsonLdMatch = rendered.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(jsonLdMatch);
  assert.doesNotMatch(jsonLdMatch[1], /<\/script>/i);

  const parsed = JSON.parse(jsonLdMatch[1]);
  assert.equal(parsed.url, 'https://meshery.io/</script>');
  assert.equal(parsed.name, 'Meshery "Cloud" </script><script>alert(1)</script>');
  assert.equal(parsed.description, 'Line 1 "quoted"\n</script>Line 2');
});

test('discussion, safe-url, copy-and-download, and header JSON-LD match Jekyll 4.4.1 filter behavior', { skip: !hasJekyllGems }, () => {
  const result = spawnSync(
    'ruby',
    ['-'],
    {
      cwd: repoRoot,
      env: rubyEnv,
      input: `
        require "jekyll"
        require "jekyll-seo-tag"
        require "jekyll-feed"

        config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true).merge(
          "url" => "https://meshery.io/</script>",
          "title" => "Meshery \\"Cloud\\" </script><script>alert(1)</script>",
          "description" => "Desc\\n</script>End"
        )
        site = Jekyll::Site.new(config)
        site.reset

        safe_url_tpl = File.read(File.join(${JSON.stringify(includesDir)}, "safe-url.html"), encoding: "UTF-8")
        [
          ["/\\tevil.example", ""],
          ["/\\\\evil.example", ""],
          ["/assets/logo.svg", "/assets/logo.svg"],
          ["javascript:alert(1)", ""]
        ].each do |input, expected|
          rendered = site.liquid_renderer.file("safe-url.html").parse(safe_url_tpl).render!(
            site.site_payload.merge("include" => { "url" => input }),
            :registers => { :site => site }
          ).strip
          abort("safe-url mismatch for #{input.inspect}: #{rendered.inspect}") unless rendered == expected
        end

        discuss_data = {
          "users" => [{ "id" => 1, "name" => "Author" }],
          "topic_list" => {
            "topics" => [
              {
                "id" => 8437,
                "slug" => "meshery-topic?v=1&x=<y>",
                "title" => "Discuss Topic",
                "created_at" => "2026-12-01T00:00:00Z",
                "views" => 10,
                "posters" => [{ "user_id" => 1 }]
              }
            ]
          }
        }
        site.data["discuss"] = { "meshery" => discuss_data }
        ["popular-discuss-posts.html", "related-discussion.html"].each do |file|
          path = File.join(${JSON.stringify(includesDir)}, file)
          out = site.liquid_renderer.file(path).parse(File.read(path, encoding: "UTF-8")).render!(
            site.site_payload.merge("include" => { "tag" => "meshery" }),
            :registers => { :site => site }
          )
          abort("missing numeric topic URL in #{file}") unless out.include?("https://discuss.meshery.io/t/meshery-topic?v=1&x=%3Cy%3E/8437")
        end

        pages_col = Jekyll::Collection.new(site, "pages")
        doc = Jekyll::Document.new(File.join(${JSON.stringify(repoRoot)}, "collections", "_pages", "extensions.html"), :site => site, :collection => pages_col)
        doc.merge_data!({ "title" => "Extensions", "url" => "/extensions/", "layout" => "default" })
        header_path = File.join(${JSON.stringify(includesDir)}, "header.html")
        header_tpl = site.liquid_renderer.file(header_path).parse(File.read(header_path, encoding: "UTF-8"))
        puts header_tpl.render!(
          site.site_payload.merge("page" => doc.to_liquid),
          :registers => { :site => site, :page => doc.to_liquid }
        )
      `,
      encoding: 'utf8',
    }
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const jsonLdMatches = [...result.stdout.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  const websiteBlock = jsonLdMatches.find((m) => m[1].includes('"@type": "WebSite"'));
  assert.ok(websiteBlock, 'WebSite JSON-LD block missing from rendered header');
  assert.doesNotMatch(websiteBlock[1], /<\/script>/i);
  const parsed = JSON.parse(websiteBlock[1]);
  assert.equal(parsed.url, 'https://meshery.io/</script>');
  assert.equal(parsed.name, 'Meshery "Cloud" </script><script>alert(1)</script>');
  assert.equal(parsed.description, 'Desc\n</script>End');
});

test('catalog-store.html escapes design type badges and strips path traversal from technology slugs', () => {
  const tpl = readRepoFile('_includes', 'catalog-store.html');
  const html = liquid.parseAndRenderSync(tpl, {
    site: {
      baseurl: '',
      catalog: [
        {
          patternId: 'id-1',
          name: 'Test Design',
          type: 'deployment<script>alert(1)</script>',
          compatibility: ['../../etc/passwd', 'Istio'],
          patternInfo: 'Description',
          userName: 'Author',
          createdAt: '2026-12-01',
          url: '/catalog/deployment/test-id-1.html',
        },
      ],
    },
  });

  assert.doesNotMatch(html, /<span class="cstore-badge">deployment<script>/);
  assert.match(html, /<span class="cstore-badge">deployment&lt;script&gt;alert\(1\)&lt;\/script&gt;<\/span>/);
  assert.match(html, /replace\(\/\[\^a-z0-9-\]\/gi, ""\)/);
});

test('toc.js builds safe DOM text nodes without innerHTML and skips missing selectors', () => {
  const tocSource = readRepoFile('assets', 'js', 'toc.js');
  const fakeDoc = {
    createElement: createMockElement,
    addEventListener() {},
    querySelector(sel) {
      if (sel === '#content') {
        return {
          querySelectorAll() {
            return [{ tagName: 'H2', textContent: '<img src=x onerror=alert(91234)>' }];
          },
        };
      }
      if (sel === '#toc') return fakeToc;
      return null;
    },
  };
  const fakeToc = createMockElement('div');
  const sandbox = { document: fakeDoc, module: { exports: {} }, exports: {} };
  vm.runInNewContext(tocSource, sandbox);

  sandbox.module.exports.generateTableOfContents('#content', '#toc');
  assert.equal(fakeToc.children.length, 2);
  const ul = fakeToc.children[1];
  const anchor = ul.children[0].children[0];
  assert.equal(anchor.tagName, 'A');
  assert.equal(anchor.textContent, '<img src=x onerror=alert(91234)>');
  assert.equal(anchor.children.length, 0);

  // Should not throw when selectors are missing
  sandbox.module.exports.generateTableOfContents('#missing', '#toc');
});

test('thumbnail-clickable.js rejects javascript/data URLs and encodes patternId', () => {
  const thumbSource = readRepoFile('assets', 'js', 'thumbnail-clickable.js');
  const created = [];
  const fakeDoc = {
    body: {
      style: {},
      children: [],
      appendChild(el) {
        this.children.push(el);
        created.push(el);
      },
      contains(el) {
        return this.children.includes(el);
      },
      removeChild(el) {
        const idx = this.children.indexOf(el);
        if (idx > -1) this.children.splice(idx, 1);
      },
    },
    createElement: createMockElement,
    getElementById() {
      return null;
    },
    addEventListener() {},
    removeEventListener() {},
  };
  const warnings = [];
  const sandbox = {
    document: fakeDoc,
    URL,
    console: { warn: (...args) => warnings.push(args) },
    module: { exports: {} },
    exports: {},
  };
  vm.runInNewContext(thumbSource, sandbox);

  assert.equal(
    sandbox.module.exports.sanitizeImageUrl('   '),
    '/assets/images/patterns/service-mesh.svg'
  );
  assert.equal(warnings.length, 0);

  for (const unsafeUrl of [
    'javascript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/icon.svg',
    '/\tevil.example/icon.svg',
    '/\nevil.example/icon.svg',
    '/\\evil.example/icon.svg',
    'https://evil.example/\ticon.svg',
    'https:evil.example/icon.svg',
  ]) {
    assert.equal(
      sandbox.module.exports.sanitizeImageUrl(unsafeUrl),
      '/assets/images/patterns/service-mesh.svg',
      `expected fallback for unsafe URL: ${unsafeUrl}`
    );
  }
  assert.equal(warnings.length, 8);

  assert.equal(
    sandbox.module.exports.sanitizeImageUrl('/assets/images/logo.svg'),
    '/assets/images/logo.svg'
  );
  assert.equal(
    sandbox.module.exports.sanitizeImageUrl('assets/images/logo.svg'),
    'assets/images/logo.svg'
  );
  assert.equal(
    sandbox.module.exports.sanitizeImageUrl('https://meshery.io/assets/images/logo.svg'),
    'https://meshery.io/assets/images/logo.svg'
  );
  assert.equal(warnings.length, 8);

  sandbox.module.exports.toggleFullScreenImage('../secret?x=1', 'design');
  assert.equal(created.length, 1);
  const img = created[0].children[0];
  assert.match(img.src, /\.\.%2Fsecret%3Fx%3D1\.png$/);
});

test('homePage-integrations.html renders cards using DOM textContent and blocks javascript URLs', () => {
  const tpl = readRepoFile('_includes', 'partials', 'homePage-integrations.html');
  const scriptMatch = tpl.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  // Replace ES module import with test payload containing XSS and unsafe URLs
  const scriptBody = scriptMatch[1].replace(
    /import\s+data\s+from\s+"[^"]+";/,
    `const data = [
      { name: '<img src=x onerror=alert(91234)>', permalink: 'javascript:alert(1)', color: 'javascript:alert(2)' },
      { name: 'CtrlBypass', permalink: '/\\tevil.example', color: '/\\\\evil.example/icon.svg' },
      { name: 'ProtoRel', permalink: '//evil.example/page', color: 'https://evil.example/\\ticon.svg' },
      { name: 'RelModel', permalink: 'integrations/k8s', color: 'assets/images/k8s.svg' },
      { name: 'Istio', permalink: 'https://docs.meshery.io/extensibility/integrations/istio', color: '/assets/images/istio.svg' }
    ];`
  );

  const integContainer = createMockElement('div');
  const toggleButton = Object.assign(createMockElement('a'), {
    addEventListener() {},
  });
  const fakeDoc = {
    createDocumentFragment: () => createMockElement('fragment'),
    createElement: createMockElement,
    getElementById(id) {
      if (id === 'integContainer') return integContainer;
      if (id === 'integration-heading') return createMockElement('h1');
      return null;
    },
    querySelector(sel) {
      return sel === '.toggle-text' ? toggleButton : null;
    },
  };

  const warnings = [];
  vm.runInNewContext(scriptBody, {
    document: fakeDoc,
    window: { siteBaseUrl: '' },
    URL,
    console: { warn: (...args) => warnings.push(args) },
  });

  const fragment = integContainer.children[0];
  assert.equal(fragment.children.length, 5);

  const badCard = fragment.children[0];
  assert.equal(badCard.href, '#');
  const badImg = badCard.children[0].children[0].children[0];
  assert.equal(badImg.src, '');
  const badP = badCard.children[0].children[1].children[0];
  assert.equal(badP.textContent, '<img src=x onerror=alert(91234)>');
  assert.equal(badP.children.length, 0);

  const ctrlCard = fragment.children[1];
  assert.equal(ctrlCard.href, '#');
  assert.equal(ctrlCard.children[0].children[0].children[0].src, '');

  const protoCard = fragment.children[2];
  assert.equal(protoCard.href, '#');
  assert.equal(protoCard.children[0].children[0].children[0].src, '');

  const relCard = fragment.children[3];
  assert.equal(relCard.href, 'integrations/k8s');
  assert.equal(relCard.children[0].children[0].children[0].src, 'assets/images/k8s.svg');

  const goodCard = fragment.children[4];
  assert.equal(goodCard.href, 'https://docs.meshery.io/extensibility/integrations/istio');
  assert.equal(warnings.length, 6);
});
