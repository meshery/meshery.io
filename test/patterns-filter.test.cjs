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
    '// This function checks if the gloabalTechnologyList'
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
