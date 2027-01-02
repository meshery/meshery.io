'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync('js/catalog-shortlist.js', 'utf8');
function setup(initial, options = {}) {
  const events = {};
  function node(tag = 'div') {
    const handlers = {};
    return { tag, dataset: {}, attributes: {}, children: [], hidden: false, textContent: '', checked: false,
      setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; },
      addEventListener(k, fn) { handlers[k] = fn; }, fire(k, e = {}) { if (handlers[k]) handlers[k].call(this, e); },
      append(...v) { this.children.push(...v); }, appendChild(v) { this.children.push(v); return v; },
      replaceChildren(...v) { this.children = v; }, contains(target) { return this === target || this.children.some(child => child.contains?.(target)); }, focus() { this.focused = true; document.activeElement = this; } };
  }
  const elements = {};
  ['shortlist-notice','shortlist-list','shortlist-count','shortlist-empty','shortlist-compare','shortlist-table','shortlist-feedback','shortlist-toggle','shortlist-panel','shortlist-comparison'].forEach(k => elements[k] = node());
  elements['shortlist-panel'].hidden = true;
  const cards = (options.designIds || ['a', 'b']).map(id => { const c = node(); c.dataset = { designId: id, name: id, type: 'deployment', tech: 'kubernetes', description: 'description' }; c.button = node('button'); c.link = node('a'); c.link.attributes.href = '/' + id; c.querySelector = q => q === '.shortlist-save' ? c.button : c.link; return c; });
  const root = { querySelectorAll: () => cards };
  let stored = initial;
  const storage = { getItem() { if (options.readFailure) throw new Error('blocked'); return stored; }, setItem(k, v) { if (options.writeFailure) throw new Error('blocked'); stored = v; } };
  const document = { querySelector: () => root, getElementById: id => elements[id], createElement: node };
  const context = { document, window: { addEventListener(k, fn) { events[k] = fn; } }, Set, Map, Array, JSON, String, TypeError, SyntaxError };
  Object.defineProperty(context, 'localStorage', { get() { if (options.getterFailure) throw new DOMException('Access denied', 'SecurityError'); return storage; } });
  vm.runInNewContext(source, context);
  return { cards, elements, storage, document, get stored() { return stored; }, set stored(value) { stored = value; }, events };
}
test('saves, restores and removes a design without duplicates', () => {
  const first = setup(null); first.cards[0].button.fire('click');
  assert.deepEqual(JSON.parse(first.stored), ['a']);
  const second = setup(first.stored); assert.equal(second.cards[0].button.attributes['aria-pressed'], 'true');
  second.cards[0].button.fire('click'); assert.deepEqual(JSON.parse(second.stored), []);
  const duplicate = setup('["a","a"]'); assert.equal(duplicate.elements['shortlist-count'].textContent, '1');
});
test('storage errors preserve current visit and show a notice', () => {
  for (const opts of [{ readFailure: true }, { writeFailure: true }, { getterFailure: true }]) {
    const app = setup(null, opts); app.cards[0].button.fire('click');
    assert.equal(app.elements['shortlist-count'].textContent, '1');
    assert.match(app.elements['shortlist-notice'].textContent, /only for this visit/);
  }
});
test('invalid data is ignored and missing designs are removed', () => {
  const invalid = setup('{'); assert.equal(invalid.elements['shortlist-count'].textContent, '0'); assert.match(invalid.elements['shortlist-notice'].textContent, /could not be read/);
  const stale = setup('["missing","a"]'); assert.equal(stale.elements['shortlist-count'].textContent, '1'); assert.deepEqual(JSON.parse(stale.stored), ['a']); assert.match(stale.elements['shortlist-notice'].textContent, /no longer available/);
});
test('comparison requires two selections and uses current metadata', () => {
  const app = setup('["a","b"]'); const items = app.elements['shortlist-list'].children;
  const a = items[0].children[0].children[0]; const b = items[1].children[0].children[0];
  a.checked = true; a.fire('change'); assert.equal(app.elements['shortlist-compare'].disabled, true);
  b.checked = true; b.fire('change'); assert.equal(app.elements['shortlist-compare'].disabled, false);
  app.elements['shortlist-compare'].fire('click'); assert.equal(app.elements['shortlist-table'].hidden, false);
  assert.equal(app.elements['shortlist-table'].children[0].textContent, 'Comparison of selected designs');
});

test('saving from a stale tab preserves a newer save before the storage event arrives', () => {
  const app = setup(null);
  app.stored = '["b"]';
  app.cards[0].button.fire('click');
  assert.deepEqual(JSON.parse(app.stored), ['b', 'a']);
});
test('a storage read failure during synchronization preserves the current shortlist', () => {
  const options = {};
  const app = setup('["a"]', options);
  options.readFailure = true;
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(app.elements['shortlist-count'].textContent, '1');
});
test('sessionStorage events do not reset comparison selections', () => {
  const app = setup('["a","b"]');
  for (const item of app.elements['shortlist-list'].children) {
    const checkbox = item.children[0].children[0]; checkbox.checked = true; checkbox.fire('change');
  }
  app.elements['shortlist-compare'].fire('click');
  app.events.storage({ key: null, storageArea: {} });
  assert.equal(app.elements['shortlist-table'].hidden, false);
});
test('comparison preserves pipes in description text', () => {
  const app = setup('["a","b"]');
  app.cards[0].dataset.description = 'Run foo | bar';
  for (const item of app.elements['shortlist-list'].children) {
    const checkbox = item.children[0].children[0]; checkbox.checked = true; checkbox.fire('change');
  }
  app.elements['shortlist-compare'].fire('click');
  assert.equal(app.elements['shortlist-table'].children[2].children[2].children[1].textContent, 'Run foo | bar');
});

test('cross-tab removal prunes selection, hides comparison and restores focus', () => {
  const app = setup('["a","b"]');
  const checkbox = app.elements['shortlist-list'].children[0].children[0].children[0];
  checkbox.checked = true; checkbox.fire('change'); checkbox.focus();
  app.stored = '["b"]';
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(app.elements['shortlist-count'].textContent, '1');
  assert.equal(app.elements['shortlist-compare'].disabled, true);
  assert.equal(app.document.activeElement, app.elements['shortlist-toggle']);
  app.stored = null;
  app.events.storage({ key: null, storageArea: app.storage });
  assert.equal(app.elements['shortlist-count'].textContent, '0');
  assert.equal(app.elements['shortlist-empty'].hidden, false);
});
test('unchanged storage events preserve a visible comparison', () => {
  const app = setup('["a","b"]');
  for (const item of app.elements['shortlist-list'].children) {
    const checkbox = item.children[0].children[0]; checkbox.checked = true; checkbox.fire('change');
  }
  app.elements['shortlist-compare'].fire('click');
  assert.equal(app.elements['shortlist-comparison'].hidden, false);
  assert.equal(app.document.activeElement, app.elements['shortlist-comparison']);
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(app.elements['shortlist-table'].hidden, false);
});
test('cross-tab additions preserve focus on a retained shortlist control', () => {
  const app = setup('["a"]');
  app.elements['shortlist-list'].children[0].children[0].children[0].focus();
  app.stored = '["a","b"]';
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(app.document.activeElement, app.elements['shortlist-list'].children[0].children[0].children[0]);
});
test('invalid schemas and mixed entries never create invalid rows', () => {
  for (const raw of ['null', '{}', '42', '"old format"']) {
    const app = setup(raw);
    assert.equal(app.elements['shortlist-count'].textContent, '0');
    assert.match(app.elements['shortlist-notice'].textContent, /could not be read/);
  }
  const app = setup('[null,42,{},"","a","a","removed"]');
  assert.equal(app.elements['shortlist-count'].textContent, '1');
  assert.deepEqual(JSON.parse(app.stored), ['a']);
});
test('failed stale-ID cleanup preserves valid designs in memory', () => {
  const app = setup('["a","removed"]', { writeFailure: true });
  assert.equal(app.elements['shortlist-count'].textContent, '1');
  assert.match(app.elements['shortlist-notice'].textContent, /only for this visit/);
  app.cards[1].button.fire('click');
  assert.equal(app.elements['shortlist-count'].textContent, '2');
});
test('removal uses the displayed intent even when another tab already removed it', () => {
  const app = setup('["a"]'); app.stored = '["b"]';
  app.cards[0].button.fire('click');
  assert.deepEqual(JSON.parse(app.stored), ['b']);
});

test('cross-tab save preserves a comparison until a selected design is removed', () => {
  const app = setup('["a","b"]', { designIds: ['a', 'b', 'c'] });
  const elements = app.elements;
  for (const item of elements['shortlist-list'].children) {
    const checkbox = item.children[0].children[0];
    checkbox.checked = true;
    checkbox.fire('change');
  }

  elements['shortlist-compare'].fire('click');
  const comparison = elements['shortlist-comparison'];
  const table = elements['shortlist-table'];
  const originalCaption = table.children[0];
  assert.equal(comparison.hidden, false);
  assert.equal(app.document.activeElement, comparison);

  app.stored = '["a","b","c"]';
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(elements['shortlist-count'].textContent, '3');
  assert.equal(comparison.hidden, false);
  assert.equal(table.hidden, false);
  assert.equal(table.children[0], originalCaption);
  assert.equal(app.document.activeElement, comparison);

  app.stored = '["b","c"]';
  app.events.storage({ key: 'meshery.catalog.shortlist.v1', storageArea: app.storage });
  assert.equal(comparison.hidden, true);
  assert.equal(table.hidden, true);
  assert.equal(elements['shortlist-compare'].disabled, true);
  assert.equal(app.document.activeElement, elements['shortlist-toggle']);
});
