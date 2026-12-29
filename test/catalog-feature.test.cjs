'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const html = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'partials', 'catalog-feature.html'),
  'utf8'
).replace(/<!--[\s\S]*?-->/g, '');

const anchors = html.match(/<a\b[^>]*>/gi) || [];

for (const [destination, label] of [
  ['designs', 'Browse Meshery Designs (opens in a new tab)'],
  ['models', 'Browse Meshery Models (opens in a new tab)'],
]) {
  test(`Catalog ${destination} card has a descriptive accessible name`, () => {
    const links = anchors.filter((anchor) =>
      anchor.includes(`href="{{ '/catalog/${destination}' | relative_url }}"`)
    );

    assert.equal(links.length, 1);
    assert.ok(
      links[0].includes(`aria-label="${label}"`),
      `Missing accessible name: ${label}`
    );
  });
}
