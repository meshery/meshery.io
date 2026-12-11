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

// single-page-extension.html escapes extensionInfo and extensionCaveats, so
// any markup in them is shown to readers as literal text.
test('extension descriptions contain no HTML tags', () => {
  const yaml = require('js-yaml');
  const dir = path.join(root, 'collections', '_extensions');
  const tag = /<\/?[a-z][^>]*>/i;

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const frontMatter = read('collections', '_extensions', file).match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(frontMatter, `${file} has no front matter`);
    const data = yaml.load(frontMatter[1]);
    for (const key of ['extensionInfo', 'extensionCaveats']) {
      assert.doesNotMatch(String(data[key] || ''), tag, `${file} ${key}`);
    }
  }
});
