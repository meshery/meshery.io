'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const template = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'partials', 'individual-component.html'),
  'utf8'
);

const liquid = new Liquid({
  root: path.join(__dirname, '..', '_includes'),
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});

liquid.registerFilter('relative_url', (url) => url);
liquid.registerFilter('url_decode', (str) => decodeURIComponent(String(str || '').replace(/\+/g, ' ')));
liquid.registerFilter('markdownify', (str) => {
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
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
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
