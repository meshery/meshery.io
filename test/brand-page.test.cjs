'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const brandHtmlRaw = fs.readFileSync(
  path.join(repoRoot, 'collections', '_pages', 'brand.html'),
  'utf8'
);
const brandScss = fs.readFileSync(
  path.join(repoRoot, '_sass', 'brand.scss'),
  'utf8'
);

const body = brandHtmlRaw
  .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
  .replace(/<!--[\s\S]*?-->/g, '');

test('Brand page has a single h1 and valid heading hierarchy without skips', () => {
  const headings = [...body.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(
    (match) => ({
      level: Number(match[1]),
      text: match[2].replace(/<[^>]+>/g, '').trim(),
    })
  );

  const h1s = headings.filter((h) => h.level === 1);
  assert.equal(h1s.length, 1);
  assert.equal(h1s[0].text, "Meshery's Brand Kit");

  for (let i = 1; i < headings.length; i += 1) {
    assert.ok(
      headings[i].level <= headings[i - 1].level + 1,
      `Heading level jumped from h${headings[i - 1].level} ("${headings[i - 1].text}") to h${headings[i].level} ("${headings[i].text}")`
    );
  }
});

const expectedThemePairs = [
  ['assets/images/brand/rect-left-dark.svg', 'assets/images/brand/rect-left-light.svg'],
  ['assets/images/brand/rect-mobile-dark-left.svg', 'assets/images/brand/rect-mobile-light-left.svg'],
  ['assets/images/brand/rect-right-dark.svg', 'assets/images/brand/rect-right-light.svg'],
  ['assets/images/brand/rect-mobile-dark-right.svg', 'assets/images/brand/rect-mobile-light-right.svg'],
  ['assets/images/brand/meshery-logo-and-text-dark.svg', 'assets/images/brand/meshery-logo-and-text-light.svg'],
];

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']+)["']`, 'i'));
  return match ? match[1] : '';
}

function stripBaseUrl(assetPath) {
  const match = assetPath.match(/^(?:\{\{\s*site\.baseurl\s*\}\})?\/(.+)$/);
  assert.ok(match, `Expected root-relative or site.baseurl-prefixed asset URL, got: ${assetPath}`);
  return match[1];
}

test('Brand page avoids duplicate logo-dark-light IDs and uses valid themed dark/light assets', () => {
  assert.doesNotMatch(body, /\bid\s*=\s*["']logo-dark-light["']/i);

  const themeImgs = [...body.matchAll(/<img\b[^>]*data-logo-for-dark=[^>]*>/gi)].map(
    (match) => match[0]
  );
  assert.equal(themeImgs.length, expectedThemePairs.length);

  themeImgs.forEach((tag, index) => {
    const [expectedDark, expectedLight] = expectedThemePairs[index];
    const src = stripBaseUrl(attr(tag, 'src'));
    const dark = stripBaseUrl(attr(tag, 'data-logo-for-dark'));
    const light = stripBaseUrl(attr(tag, 'data-logo-for-light'));

    assert.match(tag, /\bclass\s*=\s*["'][^"']*\blogo-dark-light\b[^"']*["']/i);
    assert.equal(dark, expectedDark);
    assert.equal(light, expectedLight);
    assert.equal(src, expectedDark);
    assert.ok(fs.existsSync(path.join(repoRoot, dark)), `Missing dark asset: ${dark}`);
    assert.ok(fs.existsSync(path.join(repoRoot, light)), `Missing light asset: ${light}`);
  });
});

test('Brand page download CTAs avoid nested buttons inside anchor links', () => {
  const anchors = [...body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)];
  assert.ok(anchors.length >= 5);

  for (const match of anchors) {
    assert.doesNotMatch(
      match[1],
      /<button\b/i,
      `Nested <button> found inside anchor: ${match[0].slice(0, 80)}`
    );
  }

  const ctaLinks = [...body.matchAll(/<a\b[^>]*\bdownload-button\b[^>]*>([\s\S]*?)<\/a>/gi)];
  assert.equal(ctaLinks.length, 5);

  for (const match of ctaLinks) {
    assert.match(match[0], /\bdownload-button-wrapper\b/);
    assert.match(match[1], /<svg\b[^>]*aria-hidden=["']true["']/i);
  }
});

test('Brand stylesheet preserves download-button typography and styles h2/h3 headings', () => {
  assert.match(brandScss, /\.download-button\s*\{[^}]*?font-family:\s*"Open Sans"/);
  assert.match(brandScss, /\.content-body-section\s+h2(?=\s*(?:,|\{))/);
  assert.match(brandScss, /\.content-body-section\s+h3(?=\s*(?:,|\{))/);
  assert.match(
    brandScss,
    /@media\s*\(max-width:\s*768px\)\s*\{\s*h1,\s*\.content-body-section\s+h2\s*\{[^}]*?(?:^|[;\s])font-size:\s*24px;/m
  );
  assert.match(
    brandScss,
    /(?:^|})\s*\.download-button:focus-visible\s*\{[^}]*?(?:^|[;\s])outline:\s*(?!none\b|0(?:[a-z%]|\s|;|$))[^;]+;/m
  );
  assert.doesNotMatch(
    brandScss,
    /\.download-button:focus-visible\s*\{[^}]*?(?:^|[;\s])outline:\s*(?:none\b|0(?:[a-z%]|\s|;|$))/m
  );
  assert.match(
    brandScss,
    /\.download-button:hover(?=\s*(?:,|\{))[^{]*\{[^}]*?(?:^|[;\s])color:\s*#000;/m
  );
});
