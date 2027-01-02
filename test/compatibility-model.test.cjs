'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const includesDir = path.join(__dirname, '..', '_includes');
const compatibilityTemplate = fs.readFileSync(
  path.join(includesDir, 'partials', 'compatibility.html'),
  'utf8'
);
const compatibilityModelTemplate = fs.readFileSync(
  path.join(includesDir, 'partials', 'compatibility-model.html'),
  'utf8'
);
const individualComponentTemplate = fs.readFileSync(
  path.join(includesDir, 'partials', 'individual-component.html'),
  'utf8'
);

function createLiquid(baseurl = '') {
  const engine = new Liquid({
    root: includesDir,
    jekyllInclude: true,
    strictFilters: true,
  });

  engine.registerFilter('relative_url', (url) => {
    if (!url || typeof url !== 'string') return url;
    if (/^(?:[a-z]+:)?\/\//i.test(url)) return url;
    const normalized = url.startsWith('/') ? url : `/${url}`;
    return `${baseurl}${normalized}`;
  });
  engine.registerFilter('slugify', (val) =>
    String(val ?? '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );
  engine.registerFilter('where', (items, key, value) =>
    Array.isArray(items) ? items.filter((item) => item && item[key] === value) : []
  );
  engine.registerFilter('url_decode', (val) => decodeURIComponent(String(val ?? '')));
  engine.registerFilter('markdownify', (val) => String(val ?? ''));
  engine.registerFilter('safe_markdownify', (val) => String(val ?? ''));
  const safeUriAscii = new Set(
    "!#$&'()*+,-./0123456789:;=?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[]_abcdefghijklmnopqrstuvwxyz~".split('')
  );
  engine.registerFilter('uri_escape', (val) =>
    String(val ?? '').replace(/%[0-9A-Fa-f]{2}|[^]/gu, (token) => {
      if (token.length === 3 && token[0] === '%') return token;
      const code = token.codePointAt(0);
      if (code < 0x80 && safeUriAscii.has(token)) return token;
      return Array.from(Buffer.from(token, 'utf8'), (b) => `%${b.toString(16).toUpperCase().padStart(2, '0')}`).join('');
    })
  );

  return engine;
}

const site = {
  baseurl: '',
  models: [
    {
      slug: 'istio-base',
      url: '/catalog/models/istio-base',
      colorIcon: '/assets/images/integration/istio-base/icons/color/istio-base-color.svg',
    },
    {
      slug: 'istio-ratelimit-operator',
      url: '/catalog/models/istio-ratelimit-operator',
      colorIcon: '/assets/images/integration/istio-ratelimit-operator/icons/color/istio-ratelimit-operator-color.svg',
    },
    {
      slug: 'kubernetes',
      url: '/catalog/models/kubernetes',
      colorIcon: '/assets/images/integration/kubernetes/icons/color/kubernetes-color.svg',
    },
  ],
  'custom-models': [
    {
      slug: 'exoscale-icons',
      url: '/catalog/custom-models/exoscale-icons',
      colorIcon: '/assets/images/custom-integration/exoscale-icons/icons/exoscale-logo.svg',
    },
  ],
};

test('compatibility partial omits 404 links and missing SVGs for annotation-only models', () => {
  const engine = createLiquid();
  const html = engine.parseAndRenderSync(compatibilityTemplate, {
    site,
    pattern: {
      compatibility: ['meshery-flowchart', 'meshery-shapes', 'Istio', 'exoscale-icons', 'Traefik', ''],
    },
  });

  assert.ok(!html.includes('/catalog/models/meshery-flowchart'));
  assert.ok(!html.includes('/catalog/models/meshery-shapes'));
  assert.ok(!html.includes('/catalog/models/traefik'));
  assert.ok(!html.includes('meshery-flowchart-color.svg'));
  assert.ok(!html.includes('meshery-shapes-color.svg'));
  assert.ok(
    html.includes('<img class="service-mesh-image" src="/assets/images/meshery-color.svg" alt="meshery-flowchart"')
  );
  assert.ok(
    html.includes('<img class="service-mesh-image" src="/assets/images/meshery-color.svg" alt="meshery-shapes"')
  );
  assert.ok(html.includes('<a href="/catalog/models/istio-base"><img'));
  assert.ok(
    html.includes(
      '<a href="/catalog/custom-models/exoscale-icons"><img class="service-mesh-image" src="/assets/images/custom-integration/exoscale-icons/icons/exoscale-logo.svg"'
    )
  );
  assert.ok(html.includes('<img class="service-mesh-image" src="/assets/images/adapters/traefik-mesh.svg" alt="Traefik"'));
});

test('compatibility-model text mode omits 404 links for models without pages and keeps valid ones', () => {
  const engine = createLiquid('/subpath');
  const mesheryShapes = engine.parseAndRenderSync(compatibilityModelTemplate, {
    site,
    include: { item: 'meshery-shapes', mode: 'text' },
  });
  assert.equal(mesheryShapes.trim(), 'Meshery-shapes');

  const k8s = engine.parseAndRenderSync(compatibilityModelTemplate, {
    site,
    include: { item: 'kubernetes', mode: 'text' },
  });
  assert.equal(k8s.trim(), '<a href="/subpath/catalog/models/kubernetes">Kubernetes</a>');

  const exoscale = engine.parseAndRenderSync(compatibilityModelTemplate, {
    site,
    include: { item: 'exoscale-icons', mode: 'text' },
  });
  assert.equal(exoscale.trim(), '<a href="/subpath/catalog/custom-models/exoscale-icons">Exoscale-icons</a>');
});

test('individual-component MODELS section renders comma-separated models without 404 links', () => {
  const engine = createLiquid();
  const html = engine.parseAndRenderSync(individualComponentTemplate, {
    site,
    page: {
      name: 'Design Annotation Patterns',
      patternId: '69fdde5f-c7fb-404f-b785-154586b354ae',
      patternInfo: 'Test%20info',
      patternCaveats: 'Test%20caveats',
      type: 'deployment',
      userId: 'user-1',
      userName: 'Test User',
      createdAt: '2025-09-03T11:34:20Z',
      publishedVersion: '0.0.3',
      compatibility: ['meshery-flowchart', 'meshery-shapes', 'kubernetes'],
    },
  });

  assert.ok(!html.includes('/catalog/models/meshery-flowchart'));
  assert.ok(!html.includes('/catalog/models/meshery-shapes'));
  assert.ok(html.includes('<a href="/catalog/models/kubernetes">Kubernetes</a>'));
  assert.ok(html.includes('Meshery-flowchart'));
  assert.ok(html.includes('Meshery-shapes'));
});

test('compatibility-model literal icon_src paths exist on disk', () => {
  const repoRoot = path.join(__dirname, '..');
  const literalPaths = Array.from(
    compatibilityModelTemplate.matchAll(/assign\s+icon_src\s*=\s*['"]([^'"]+)['"](?!\s*\|\s*append)/g),
    (match) => match[1]
  );

  assert.ok(literalPaths.length > 0, 'Expected at least one literal icon_src assignment in compatibility-model.html');
  for (const iconPath of literalPaths) {
    assert.ok(
      iconPath.startsWith('/assets/images/'),
      `Expected literal icon_src to start with /assets/images/, got: ${iconPath}`
    );
    const assetPath = path.join(repoRoot, iconPath.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(assetPath), `Missing literal icon asset: ${iconPath}`);
  }
});

test('compatibility-model dynamic integration icon paths exist on disk', () => {
  const repoRoot = path.join(__dirname, '..');
  const engine = createLiquid();
  const dynamicItems = [
    'saferwall',
    'cloudcore',
    'k8s-config-connector',
    'keda-http-scaler',
    'wordpress-operator',
  ];

  for (const item of dynamicItems) {
    const html = engine.parseAndRenderSync(compatibilityModelTemplate, {
      site,
      include: { item, mode: 'icon' },
    });
    const match = html.match(/src="([^"]+)"/);
    assert.ok(match, `Expected rendered <img> src for ${item}`);
    assert.ok(
      match[1].startsWith('/assets/images/'),
      `Expected rendered icon src for ${item} to start with /assets/images/, got: ${match[1]}`
    );
    const assetPath = path.join(repoRoot, match[1].replace(/^\/+/, ''));
    assert.ok(fs.existsSync(assetPath), `Missing icon asset for ${item}: ${match[1]}`);
  }
});
