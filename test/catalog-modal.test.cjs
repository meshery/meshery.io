'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('assets/js/catalog-modal.js', 'utf8');

// Build a minimal document mock for catalog-modal.js. Every content entry
// represents one catalog description and the number of rendered lines it has.
function setup(readyState, entries) {
  const events = {};
  const selectorCalls = [];
  const contents = entries.map(({ lines, readMore = { style: {} }, noParent = false }) => {
    const content = {
      parentElement: noParent ? undefined : { querySelector: selector => (selector === '.read-more' ? readMore : null) },
      cloneNode: () => ({ style: {}, clientHeight: lines * 20 }),
    };
    content.readMore = readMore;
    return content;
  });
  const document = {
    readyState,
    body: { appendChild() {}, removeChild() {} },
    querySelectorAll(selector) { selectorCalls.push(selector); return contents; },
    addEventListener(type, handler) { events[type] = handler; },
  };
  const window = { getComputedStyle: () => ({ lineHeight: '20px' }) };
  const context = { document, window, parseFloat, Math };
  vm.runInNewContext(source, context);
  return { contents, events, selectorCalls, document };
}

test('initializes when the script loads after DOMContentLoaded has fired', () => {
  const app = setup('complete', [
    { lines: 5, readMore: { style: {} } },
    { lines: 2, readMore: { style: {} } },
  ]);
  assert.deepEqual(app.selectorCalls, ['.contentdata']);
  assert.equal(app.contents[0].readMore.style.display, 'inline');
  assert.equal(app.contents[1].readMore.style.display, 'none');
});

test('waits for DOMContentLoaded while the document is still loading', () => {
  const app = setup('loading', [{ lines: 4, readMore: { style: {} } }]);
  assert.equal(app.selectorCalls.length, 0);
  assert.equal(typeof app.events.DOMContentLoaded, 'function');
  app.events.DOMContentLoaded();
  assert.deepEqual(app.selectorCalls, ['.contentdata']);
  assert.equal(app.contents[0].readMore.style.display, 'inline');
});

test('content without a read-more control or parent is ignored', () => {
  const app = setup('complete', [
    { lines: 6, readMore: null },
    { lines: 6, noParent: true },
  ]);
  assert.deepEqual(app.selectorCalls, ['.contentdata']);
});
