'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

const scriptPattern = /<script[^>]+thumbnail-clickable\.js/g;

// extensions/modal.html is rendered once per extension card. thumbnail-clickable.js
// declares top-level consts, so every load after the first throws
// "Identifier 'FALLBACK_IMAGE_URL' has already been declared".
test('extensions modal partial does not load thumbnail-clickable.js per card', () => {
  const partial = read('_includes', 'extensions', 'modal.html');
  assert.equal(partial.match(scriptPattern), null);
});

test('extensions page loads thumbnail-clickable.js exactly once', () => {
  const page = read('collections', '_pages', 'extensions.html');
  assert.equal((page.match(scriptPattern) || []).length, 1);
});
