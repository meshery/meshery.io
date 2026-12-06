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

  assert.match(html, /<p class="pre-white-space">Standard Kubernetes deployment pattern\.<\/p>/);
  assert.match(html, /<p class="pre-white-space">Requires metrics-server installed\.<\/p>/);
});
