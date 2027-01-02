'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const templatePath = path.join(__dirname, '..', '_includes', 'patterns-filter.html');
const template = fs.readFileSync(templatePath, 'utf8');

function createElement(tagName) {
  const attrs = new Map();
  const children = [];
  const el = {
    tagName: String(tagName).toUpperCase(),
    id: '',
    className: '',
    src: '',
    alt: '',
    type: '',
    name: '',
    value: '',
    checked: false,
    textContent: '',
    dataset: {},
    style: {},
    children,
    setAttribute(key, value) {
      attrs.set(key, String(value));
      if (key === 'id') el.id = String(value);
      if (key === 'class') el.className = String(value);
      if (key === 'alt') el.alt = String(value);
      if (key === 'src') el.src = String(value);
    },
    getAttribute(key) {
      return attrs.has(key) ? attrs.get(key) : null;
    },
    appendChild(child) {
      children.push(child);
      return child;
    },
  };

  Object.defineProperty(el, 'innerHTML', {
    get() {
      return '';
    },
    set() {
      throw new Error(`innerHTML assignment is disallowed on <${el.tagName}>`);
    },
  });

  return el;
}

function extractBlock(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Could not find start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Could not find end marker: ${endMarker}`);
  return source.slice(start, end);
}

test('patterns-filter.html renders category and technology labels safely via DOM APIs', () => {
  const loopCode = extractBlock(
    template,
    'for (let i = 0; i < cardType.length; i++)',
    'function updateTechnologyList(value)'
  );

  const categoryContainer = createElement('div');
  const container = createElement('div');
  const xssCategory = '<img-src=x onerror=alert(1)>';
  const xssTech = 'istio"<script>alert(1)</script>';

  const context = {
    document: { createElement },
    categoryContainer,
    container,
    cardType: ['service-mesh', xssCategory],
    categoryCardCount: { 'service-mesh': 3, [xssCategory]: 1 },
    globalCategoryList: ['service-mesh'],
    globalTechnologyList: [xssTech],
    cardTechnology: ['kubernetes', xssTech],
    cardCompatibility: [xssTech, xssTech],
    data: [
      {
        name: xssTech,
        color: '../assets/images/integration/istio/color.svg',
        white: '../assets/images/integration/istio/white.svg',
      },
    ],
    updateCategoryList() {},
    updateTechnologyList() {},
    showFilterCards() {},
  };

  vm.runInNewContext(loopCode, context);

  // Categories assertions
  assert.equal(categoryContainer.children.length, 2);
  const [, xssCatRow] = categoryContainer.children;
  const xssCatLabel = xssCatRow.children.find((c) => c.tagName === 'LABEL');
  assert.ok(xssCatLabel, 'Expected <label> for XSS category');
  assert.equal(xssCatLabel.children.length, 2);
  assert.equal(xssCatLabel.children[0].className, 'name');
  assert.equal(xssCatLabel.children[0].textContent, xssCategory.replace(/-/g, ' '));
  assert.equal(xssCatLabel.children[1].className, 'badge');
  assert.equal(xssCatLabel.children[1].textContent, '1');

  // Technologies assertions
  assert.equal(container.children.length, 1);
  const techRow = container.children[0];
  const techLabel = techRow.children.find((c) => c.tagName === 'LABEL');
  assert.ok(techLabel, 'Expected <label> for technology filter');
  const [img, nameDiv, badgeDiv] = techLabel.children;
  assert.equal(img.tagName, 'IMG');
  assert.equal(img.id, '');
  assert.equal(img.className, 'logo-dark-light');
  assert.equal(img.alt, '');
  assert.equal(img.src, '/assets/images/integration/istio/color.svg');
  assert.equal(img.getAttribute('data-logo-for-dark'), '/assets/images/integration/istio/white.svg');
  assert.equal(img.getAttribute('data-logo-for-light'), '/assets/images/integration/istio/color.svg');
  assert.equal(nameDiv.className, 'name');
  assert.equal(nameDiv.textContent, xssTech.replace(/-/g, ' '));
  assert.equal(badgeDiv.className, 'badge');
  assert.equal(badgeDiv.textContent, '2');
});

test('Patterns filter toggle preserves restored filters and updates the active count', () => {
  const filterToggle = createElement('button');
  const filterLabel = createElement('span');
  const categoryContainer = createElement('div');
  const technologyContainer = createElement('div');

  let clickListener;
  filterToggle.setAttribute('aria-expanded', 'false');
  filterToggle.addEventListener = (event, listener) => {
    if (event === 'click') clickListener = listener;
  };

  const first = createElement('div');
  first.setAttribute('type', 'deployment');
  first.setAttribute('technology', '["kubernetes"]');

  const second = createElement('div');
  second.setAttribute('type', 'observability');

  const cards = [first, second];
  const pageKey = '/catalog/models/';
  const storage = new Map([
    [`selected_categories_${pageKey}`, '["deployment"]'],
    [`selected_technologies_${pageKey}`, '["kubernetes"]'],
  ]);

  const elements = {
    'catalog-filter-toggle': filterToggle,
    'catalog-filter-toggle-label': filterLabel,
    'category-div': categoryContainer,
    'compatibility-div': technologyContainer,
  };

  const source = extractBlock(
    template,
    '  const filterToggle =',
    '</script>'
  ).replace(/^[ \t]*import data from [^\n]+;\n/m, '');

  vm.runInNewContext(source, {
    data: [{
      name: 'kubernetes',
      color: '../assets/kubernetes.svg',
      white: '../assets/kubernetes.svg',
    }],
    window: { location: { pathname: pageKey } },
    sessionStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    document: {
      readyState: 'complete',
      createElement,
      getElementById: id => elements[id] ??
        [...categoryContainer.children, ...technologyContainer.children]
          .map(row => row.children[0])
          .find(input => input.id === id) ?? null,
      querySelector: () => null,
      querySelectorAll: selector => selector === '.patternCard' ? cards : [],
    },
  });

  const visible = () => cards.filter(card => card.style.display === 'block');

  assert.equal(filterLabel.textContent, 'Filters (2)');
  assert.equal(filterToggle.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(visible(), [first]);

  clickListener();
  assert.equal(filterToggle.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(visible(), [first]);

  clickListener();
  assert.equal(filterToggle.getAttribute('aria-expanded'), 'false');
  assert.equal(filterLabel.textContent, 'Filters (2)');
  assert.deepEqual(visible(), [first]);

  const category = categoryContainer.children[0].children[0];
  category.checked = false;
  category.onclick();
  assert.equal(filterLabel.textContent, 'Filters (1)');

  const technology = technologyContainer.children[0].children[0];
  technology.checked = false;
  technology.onclick();
  assert.equal(filterLabel.textContent, 'Filters');
  assert.deepEqual(visible(), cards);
});
