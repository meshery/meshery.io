'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const catalogModalPath = path.join(__dirname, '..', 'assets', 'js', 'catalog-modal.js');
const catalogModalSource = fs.readFileSync(catalogModalPath, 'utf8');

function runCatalogModal({ readyState, lineHeight = '20px', fontSize = '16px', clientHeight = 80 }) {
  const readMore = { style: { display: '' } };
  const contentEl = {
    parentElement: {
      querySelector(selector) {
        return selector === '.read-more' ? readMore : null;
      },
    },
    cloneNode() {
      return { style: {}, clientHeight };
    },
  };

  let domContentLoadedHandler = null;
  const documentMock = {
    readyState,
    querySelectorAll(selector) {
      return selector === '.contentdata' ? [contentEl] : [];
    },
    addEventListener(type, fn) {
      if (type === 'DOMContentLoaded') domContentLoadedHandler = fn;
    },
    body: {
      appendChild() {},
      removeChild() {},
    },
  };

  const windowMock = {
    getComputedStyle() {
      return { lineHeight, fontSize };
    },
  };

  vm.runInNewContext(catalogModalSource, {
    document: documentMock,
    window: windowMock,
    Number,
    Math,
    parseFloat,
  });

  return {
    readMore,
    triggerDomReady() {
      if (domContentLoadedHandler) domContentLoadedHandler();
    },
  };
}

test('catalog-modal initializes immediately when lazy-loaded after DOMContentLoaded', () => {
  const { readMore } = runCatalogModal({ readyState: 'complete', clientHeight: 80, lineHeight: '20px' });
  assert.equal(readMore.style.display, 'inline');
});

test('catalog-modal waits for DOMContentLoaded when document is still loading', () => {
  const { readMore, triggerDomReady } = runCatalogModal({ readyState: 'loading', clientHeight: 40, lineHeight: '20px' });
  assert.equal(readMore.style.display, '');
  triggerDomReady();
  assert.equal(readMore.style.display, 'none');
});

test('catalog-modal falls back gracefully when computed lineHeight is normal', () => {
  const { readMore } = runCatalogModal({
    readyState: 'interactive',
    lineHeight: 'normal',
    fontSize: '16px',
    clientHeight: 96,
  });
  assert.equal(readMore.style.display, 'inline');
});
