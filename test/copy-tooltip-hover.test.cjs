'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const source = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'copy-to-clipboard.html'),
  'utf8'
);
const tooltipMatch = source.match(/class="tooltiptext" style="([^"]*)"/);
assert.ok(tooltipMatch, 'copy-to-clipboard.html should carry an inline tooltiptext style');
const tooltipStyle = tooltipMatch[1];

test('the copy tooltip touches its button, so the pointer never crosses a gap', () => {
  // 100% meets the button; 2rem keeps the tooltip inside short boxes on phones,
  // where the button is taller.
  assert.match(tooltipStyle, /\btop: min\(100%, 2rem\);/);
  assert.match(tooltipStyle, /\bright: 0;/);
  assert.match(tooltipStyle, /\bleft: auto;/);
});

test('the copy tooltip text resets when the pointer leaves the whole button', () => {
  assert.match(source, /onmouseleave="resetCopyText\(this\)"/);
  // mouseout also fires when the pointer moves between the icon and the button.
  assert.doesNotMatch(source, /onmouseout/);
});
