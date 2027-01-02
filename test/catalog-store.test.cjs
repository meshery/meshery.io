'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const vm = require('node:vm');
const { test } = require('node:test');

const catalogStore = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'catalog-store.html'),
  'utf8'
);
const catalogScript = catalogStore.match(/<script>\s*([\s\S]*?)\s*<\/script>/)[1];
const liquid = new Liquid({
  root: path.join(__dirname, '..', '_includes'),
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});
liquid.registerFilter('normalize_whitespace', (input) =>
  String(input ?? '').replace(/\s+/g, ' ').trim()
);
liquid.registerFilter('relative_url', (url) => url);
liquid.registerFilter('where_exp', (items, variable, expression) => items.filter((item) => (
  liquid.parseAndRenderSync(`{% if ${expression} %}true{% endif %}`, { [variable]: item }) === 'true'
)));

function element(properties = {}) {
  const listeners = {};
  return {
    _listeners: listeners,
    attributes: {},
    children: [],
    dataset: {},
    hidden: false,
    style: {},
    ...properties,
    setAttribute(name, value) {
      this.attributes[name] = value;
    },
    addEventListener(event, listener) {
      listeners[event] = listener;
    },
    dispatchEvent(event) {
      return listeners[event.type]?.(event);
    },
    appendChild(child) {
      const index = this.children.indexOf(child);
      if (index !== -1) this.children.splice(index, 1);
      this.children.push(child);
      child.parentNode = this;
      return child;
    },
    querySelectorAll() {
      return [];
    },
  };
}

function runCatalog(cards, sortBy, query = '', initialUrl = '', clipboard = null) {
  const grid = element();
  let gridCards = cards.slice();
  grid.querySelectorAll = (selector) => (selector === '.cstore-card' ? gridCards.slice() : []);
  grid.appendChild = (child) => {
    const index = gridCards.indexOf(child);
    if (index !== -1) gridCards.splice(index, 1);
    gridCards.push(child);
    child.parentNode = grid;
  };
  grid.order = () => gridCards.slice();
  gridCards.forEach((card) => { card.parentNode = grid; });

  const sort = element({ value: 'newest' });
  const more = element({ parentNode: element() });
  const elements = {
    'cstore-grid': grid,
    'cstore-search': element({ value: '' }),
    'cstore-sort': sort,
    'cstore-status': element(),
    'cstore-more': more,
    'cstore-empty': element(),
    'cstore-active': element(),
    'cstore-cats': element(),
    'cstore-techs': element(),
    'cstore-tech-search': element({ value: '' }),
    'cstore-clear': element(),
    'cstore-empty-clear': element(),
    'cstore-copy-link': element(),
    'cstore-copy-feedback': element(),
  };
  const root = element();
  const document = {
    getElementById(id) {
      return elements[id];
    },
    querySelector(selector) {
      return selector === '.cstore' ? root : null;
    },
    querySelectorAll(selector) {
      if (selector === '.cstore-filters input[type=checkbox]') {
        return [...elements['cstore-cats'].children, ...elements['cstore-techs'].children]
          .map((label) => label.children[0]);
      }
      return [];
    },
    createElement() {
      return element();
    },
    createTextNode(text) {
      return { nodeType: 3, textContent: text };
    },
  };
  const params = new URLSearchParams({ sort: sortBy });
  if (query) params.set('q', query);
  const location = new URL(initialUrl || `https://meshery.io/catalog/designs/?${params}`);
  const context = {
    URLSearchParams,
    clearTimeout,
    document,
    history: { replaceState(_state, _title, url) {
      const next = new URL(url, location.href);
      location.href = next.href;
    } },
    navigator: { clipboard },
    setTimeout,
    window: { location },
  };

  vm.runInNewContext(catalogScript, context);
  return { categoryBox: elements['cstore-cats'], techBox: elements['cstore-techs'], grid, sort, root, elements, location };
}

function card(name, heading, alt, type = '', text = '') {
  return element({
    dataset: { created: '2026-01-01', name, tech: '', text, type },
    heading,
    alt,
  });
}

function renderCatalogCards(designs) {
  const output = liquid.parseAndRenderSync(catalogStore, { site: { catalog: designs } });
  return [...output.matchAll(
    /<li class="cstore-card" data-name="([^"]*)" data-type="([^"]*)"[^>]*?data-text="([^"]*)"[^>]*>[\s\S]*?<img alt="([^"]*)"[\s\S]*?<h3 class="cstore-name">([\s\S]*?)<\/h3>/g
  )].map(([, name, type, text, alt, heading]) => card(name, heading.trim(), alt, type, text));
}

function shownTitles(grid) {
  return grid.order().filter((item) => !item.hidden).map((item) => item.heading);
}

function renderEligibleDesignCount(designs) {
  const output = liquid.parseAndRenderSync(
    '{% capture eligible_design_count %}{% include catalog-design-count.html %}{% endcapture %}{% assign total_designs = eligible_design_count | strip | size %}{{ total_designs }}',
    { site: { catalog: designs } }
  );
  return Number(output.trim());
}

const designs = [
  { name: '\tOnline Polling Application ', patternId: 'online', type: 'example', compatibility: [], url: '/' },
  { name: 'Alpha Zoo', patternId: 'alpha-zoo', type: 'example', compatibility: [], url: '/' },
  { name: 'alpha application', patternId: 'alpha-application', type: 'example', compatibility: [], url: '/' },
  { name: ' Alpha.tgz ', patternId: 'suffix-normalized', type: 'example', compatibility: [], url: '/' },
  { name: 'alpha', patternId: 'case-tie-lower', type: 'example', compatibility: [], url: '/' },
  { name: 'Alpha 2', patternId: 'alpha-2', type: 'example', compatibility: [], url: '/' },
  { name: 'Working with .tgz archives', patternId: 'middle-tgz-preserved', type: 'example', compatibility: [], url: '/' },
];
const expectedTitles = [
  'Online Polling Application',
  'Alpha Zoo',
  'alpha application',
  'Alpha',
  'alpha',
  'Alpha 2',
  'Working with .tgz archives',
];

test('Catalog cards render normalized design titles', () => {
  const cards = renderCatalogCards(designs);

  assert.deepEqual(cards.map((item) => item.dataset.name), expectedTitles);
  assert.deepEqual(cards.map((item) => item.heading), expectedTitles);
  assert.deepEqual(
    cards.map((item) => item.alt),
    expectedTitles.map((title) => `Snapshot of the ${title} design`)
  );
});

test('Catalog descriptions preserve spaces between line breaks', () => {
  const catalog = [
    {
      name: 'Helm Design',
      patternId: 'helm-design',
      patternInfo: 'Helm Chart\nDescription:',
      type: 'example',
      compatibility: [],
      url: '/',
    },
    {
      name: 'Helm Design Mixed Whitespace',
      patternId: 'helm-design-mixed',
      patternInfo: '  Helm   Chart\n\tDescription:  ',
      type: 'example',
      compatibility: [],
      url: '/',
    },
  ];

  const output = liquid.parseAndRenderSync(catalogStore, {
    site: { catalog },
  });

  assert.equal(
    (output.match(/data-description="Helm Chart Description:"/g) || []).length,
    2
  );

  assert.equal(
    (output.match(/<p class="cstore-desc">Helm Chart Description:<\/p>/g) || []).length,
    2
  );
});


test('landing page count matches the storefront eligibility rules', () => {
  const catalog = [
    { name: 'A valid design', patternId: 'valid', type: 'example', compatibility: [], url: '/' },
    { name: 'Another valid design', patternId: 'valid-2', type: 'example', compatibility: [], url: '/' },
    { name: 'Design without a pattern ID', type: 'example', compatibility: [], url: '/' },
    { name: 'Coming soon design', patternId: 'coming-soon', Status: 'ComingSoon', type: 'example', compatibility: [], url: '/' },
    { name: 'Untitled Design fixture', patternId: 'untitled', type: 'example', compatibility: [], url: '/' },
    { name: 'E2E TEST fixture', patternId: 'e2e', type: 'example', compatibility: [], url: '/' },
    { name: 'Publishing Test fixture', patternId: 'publishing', type: 'example', compatibility: [], url: '/' },
  ];

  const renderedCards = renderCatalogCards(catalog);
  const rawCountOutput = liquid.parseAndRenderSync(
    '{% include catalog-design-count.html %}',
    { site: { catalog: catalog } }
  );
  const landingPageCount = renderEligibleDesignCount(catalog);

  assert.equal(rawCountOutput, '11');
  assert.equal(landingPageCount, 2);
  assert.equal(landingPageCount, renderedCards.length);
  assert.deepEqual(
    renderedCards.map((item) => item.heading),
    ['A valid design', 'Another valid design']
  );
});

test('Catalog builds category checkboxes and counts from eligible typed cards', () => {
  const typedCatalog = [
    { name: 'Deployment One', patternId: 'dep-1', type: 'deployment', compatibility: [], url: '/' },
    { name: 'Deployment Two', patternId: 'dep-2', type: 'deployment', compatibility: [], url: '/' },
    { name: 'Traffic Control', patternId: 'traf-1', type: 'traffic-management', compatibility: [], url: '/' },
    { name: 'Hidden Deployment', type: 'deployment', compatibility: [], url: '/' },
  ];

  const cards = renderCatalogCards(typedCatalog);
  const { categoryBox } = runCatalog(cards, 'newest');

  const categories = categoryBox.children.map((label) => {
    const checkbox = label.children[0];
    const titleSpan = label.children[2];
    const countSpan = label.children[3];
    return {
      name: checkbox.name,
      type: checkbox.type,
      value: checkbox.value,
      title: titleSpan.textContent,
      countAttr: countSpan.attributes['data-count-cat'],
    };
  });

  assert.deepEqual(categories, [
    {
      name: 'category',
      type: 'checkbox',
      value: 'deployment',
      title: 'Deployment',
      countAttr: 'deployment',
    },
    {
      name: 'category',
      type: 'checkbox',
      value: 'traffic-management',
      title: 'Traffic management',
      countAttr: 'traffic-management',
    },
  ]);
});

test('Catalog name sorting uses normalized displayed design titles', () => {
  let cards = renderCatalogCards(designs);
  let { grid, sort } = runCatalog(cards, 'az');
  assert.equal(sort.value, 'az');
  assert.deepEqual(
    grid.order().map((item) => item.heading),
    [
      'Alpha',
      'alpha',
      'Alpha 2',
      'alpha application',
      'Alpha Zoo',
      'Online Polling Application',
      'Working with .tgz archives',
    ]
  );
  assert.deepEqual(
    grid.order()
      .filter((item) => ['Alpha', 'alpha'].includes(item.heading))
      .map((item) => item.heading),
    ['Alpha', 'alpha']
  );

  cards = renderCatalogCards(designs);
  ({ grid } = runCatalog(cards, 'za'));
  assert.deepEqual(
    grid.order().map((item) => item.heading),
    [
      'Working with .tgz archives',
      'Online Polling Application',
      'Alpha Zoo',
      'alpha application',
      'Alpha 2',
      'Alpha',
      'alpha',
    ]
  );
  assert.deepEqual(
    grid.order()
      .filter((item) => ['Alpha', 'alpha'].includes(item.heading))
      .map((item) => item.heading),
    ['Alpha', 'alpha']
  );
});

test('Catalog search matches every query word in any order', () => {
  const searchCatalog = [
    { name: 'WordPress on Kubernetes with MySQL', patternId: 'wp-mysql', type: 'deployment', compatibility: ['kubernetes'], url: '/' },
    { name: 'WordPress Deployment', patternId: 'wp', type: 'deployment', compatibility: ['kubernetes'], url: '/' },
    { name: 'MySQL Operator', patternId: 'mysql', type: 'workloads', compatibility: ['kubernetes'], url: '/' },
    { name: 'Prometheus Monitoring', patternId: 'prom', patternInfo: 'Scrapes metrics for Grafana dashboards', type: 'observability', compatibility: ['prometheus'], url: '/' },
  ];
  const search = (query) => shownTitles(runCatalog(renderCatalogCards(searchCatalog), 'az', query).grid);

  // Empty and single-word queries behave as before.
  assert.deepEqual(search(''), [
    'MySQL Operator',
    'Prometheus Monitoring',
    'WordPress Deployment',
    'WordPress on Kubernetes with MySQL',
  ]);
  assert.deepEqual(search('wordpress'), ['WordPress Deployment', 'WordPress on Kubernetes with MySQL']);
  assert.deepEqual(search('MySQL'), ['MySQL Operator', 'WordPress on Kubernetes with MySQL']);

  // Multi-word queries need every word, in any order, with any spacing.
  assert.deepEqual(search('wordpress mysql'), ['WordPress on Kubernetes with MySQL']);
  assert.deepEqual(search('mysql wordpress'), ['WordPress on Kubernetes with MySQL']);
  assert.deepEqual(search('  wordpress   mysql '), ['WordPress on Kubernetes with MySQL']);

  // A whitespace-only ?q= value (the URL restore does not trim) shows every design.
  assert.deepEqual(search('   '), [
    'MySQL Operator',
    'Prometheus Monitoring',
    'WordPress Deployment',
    'WordPress on Kubernetes with MySQL',
  ]);

  // Words can come from different fields, such as the name and the description.
  assert.deepEqual(search('grafana prometheus'), ['Prometheus Monitoring']);

  // A design missing any one of the words is not shown.
  assert.deepEqual(search('wordpress redis'), []);
});

test('shortlist comparison checkboxes do not change catalog filtering', () => {
  const cards = renderCatalogCards(designs);
  const { grid, root } = runCatalog(cards, 'az');
  const before = shownTitles(grid);
  root.dispatchEvent({ type: 'change', target: { type: 'checkbox', name: '', value: 'on', checked: true } });
  assert.deepEqual(shownTitles(grid), before);
});

test('copy link includes current search, filters and sorting and restores the same results', async () => {
  const makeCards = () => [
    element({ dataset: { name: 'Zulu', type: 'deployment', tech: 'kubernetes|istio', text: 'zulu service', created: '2026-01-01' }, heading: 'Zulu' }),
    element({ dataset: { name: 'Alpha', type: 'deployment', tech: 'kubernetes', text: 'alpha service', created: '2026-01-02' }, heading: 'Alpha' }),
    element({ dataset: { name: 'Other', type: 'observability', tech: 'prometheus', text: 'other service', created: '2026-01-03' }, heading: 'Other' }),
  ];
  let copied;
  const catalog = runCatalog(makeCards(), 'za', '', '', { writeText: async (url) => { copied = url; } });
  const category = catalog.categoryBox.children.find((label) => label.children[0].value === 'deployment').children[0];
  const technology = catalog.techBox.children.find((label) => label.children[0].value === 'kubernetes').children[0];
  for (const input of [category, technology]) {
    input.checked = true;
    catalog.root.dispatchEvent({ type: 'change', target: input });
  }
  catalog.elements['cstore-search'].value = 'service';
  catalog.elements['cstore-search'].dispatchEvent({ type: 'input' });
  await catalog.elements['cstore-copy-link'].dispatchEvent({ type: 'click' });
  const url = new URL(copied);
  assert.equal(url.searchParams.get('q'), 'service');
  assert.equal(url.searchParams.get('category'), 'deployment');
  assert.equal(url.searchParams.get('technology'), 'kubernetes');
  assert.equal(url.searchParams.get('sort'), 'za');
  assert.equal(catalog.elements['cstore-copy-feedback'].textContent, 'Link copied.');
  const restored = runCatalog(makeCards(), 'newest', '', copied);
  assert.equal(restored.elements['cstore-search'].value, 'service');
  assert.equal(restored.sort.value, 'za');
  assert.equal(restored.categoryBox.children.find((label) => label.children[0].value === 'deployment').children[0].checked, true);
  assert.equal(restored.techBox.children.find((label) => label.children[0].value === 'kubernetes').children[0].checked, true);
  assert.deepEqual(shownTitles(restored.grid), ['Zulu', 'Alpha']);
});

test('clipboard failures and unavailable clipboard explain how to copy manually', async () => {
  for (const clipboard of [null, { writeText: async () => { throw new Error('denied'); } }]) {
    const catalog = runCatalog([], 'newest', '', '', clipboard);
    await catalog.elements['cstore-copy-link'].dispatchEvent({ type: 'click' });
    assert.match(catalog.elements['cstore-copy-feedback'].textContent, /address bar/);
  }
});

test('copy link restores multiple categories and technologies and matching designs', async () => {
  const makeCards = () => [
    element({ dataset: { name: 'Alpha', type: 'deployment', tech: 'kubernetes', text: 'service alpha', created: '2026-01-01' }, heading: 'Alpha' }),
    element({ dataset: { name: 'Beta', type: 'observability', tech: 'prometheus', text: 'service beta', created: '2026-01-02' }, heading: 'Beta' }),
    element({ dataset: { name: 'Gamma', type: 'security', tech: 'kubernetes', text: 'service gamma', created: '2026-01-03' }, heading: 'Gamma' }),
    element({ dataset: { name: 'Delta', type: 'deployment', tech: 'istio', text: 'service delta', created: '2026-01-04' }, heading: 'Delta' }),
  ];
  let copied;
  const catalog = runCatalog(makeCards(), 'az', 'service', '', { writeText: async (url) => { copied = url; } });
  for (const [box, values] of [[catalog.categoryBox, ['deployment', 'observability']], [catalog.techBox, ['kubernetes', 'prometheus']]]) {
    for (const value of values) {
      const input = box.children.find((label) => label.children[0].value === value).children[0];
      input.checked = true;
      catalog.root.dispatchEvent({ type: 'change', target: input });
    }
  }
  const before = shownTitles(catalog.grid);
  await catalog.elements['cstore-copy-link'].dispatchEvent({ type: 'click' });
  const url = new URL(copied);
  assert.deepEqual(url.searchParams.get('category').split(','), ['deployment', 'observability']);
  assert.deepEqual(url.searchParams.get('technology').split(','), ['kubernetes', 'prometheus']);
  const restored = runCatalog(makeCards(), 'newest', '', copied);
  for (const [box, values] of [[restored.categoryBox, ['deployment', 'observability']], [restored.techBox, ['kubernetes', 'prometheus']]]) {
    for (const value of values) {
      assert.equal(box.children.find((label) => label.children[0].value === value).children[0].checked, true);
    }
  }
  assert.equal(restored.elements['cstore-search'].value, 'service');
  assert.equal(restored.sort.value, 'az');
  assert.deepEqual(before, ['Alpha', 'Beta']);
  assert.deepEqual(shownTitles(restored.grid), before);
});

test('removing an active filter clears copied feedback and updates the URL', async () => {
  const cards = [element({ dataset: { name: 'Alpha', type: 'deployment', tech: 'kubernetes', text: 'alpha', created: '2026-01-01' }, heading: 'Alpha' })];
  const catalog = runCatalog(cards, 'newest', '', '', { writeText: async () => {} });
  const category = catalog.categoryBox.children[0].children[0];
  category.checked = true;
  catalog.root.dispatchEvent({ type: 'change', target: category });
  await catalog.elements['cstore-copy-link'].dispatchEvent({ type: 'click' });
  assert.equal(catalog.elements['cstore-copy-feedback'].textContent, 'Link copied.');
  const chip = catalog.elements['cstore-active'].children.find((child) => child.attributes['aria-label'] === 'Remove filter deployment');
  chip.onclick();
  assert.equal(catalog.elements['cstore-copy-feedback'].textContent, '');
  assert.equal(category.checked, false);
  assert.equal(catalog.location.searchParams.has('category'), false);
});

test('an outstanding copy does not restore feedback after a filter changes', async () => {
  let finishCopy;
  const cards = [element({ dataset: { name: 'Alpha', type: 'deployment', tech: 'kubernetes', text: 'alpha', created: '2026-01-01' }, heading: 'Alpha' })];
  const catalog = runCatalog(cards, 'newest', '', '', { writeText: () => new Promise((resolve) => { finishCopy = resolve; }) });
  const pending = catalog.elements['cstore-copy-link'].dispatchEvent({ type: 'click' });
  const category = catalog.categoryBox.children[0].children[0];
  category.checked = true;
  catalog.root.dispatchEvent({ type: 'change', target: category });
  finishCopy();
  await pending;
  assert.equal(catalog.elements['cstore-copy-feedback'].textContent, '');
});
