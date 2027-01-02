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

test('Brand page avoids duplicate logo-dark-light IDs and includes fallback src on theme images', () => {
  assert.doesNotMatch(body, /\bid\s*=\s*["']logo-dark-light["']/i);

  const themeImgs = [...body.matchAll(/<img\b[^>]*data-logo-for-dark=[^>]*>/gi)].map(
    (match) => match[0]
  );
  assert.equal(themeImgs.length, 5);

  for (const tag of themeImgs) {
    assert.match(tag, /\bclass\s*=\s*["'][^"']*\blogo-dark-light\b[^"']*["']/i);
    assert.match(tag, /\bsrc\s*=\s*["'][^"']+["']/i);
    assert.match(tag, /\bdata-logo-for-light\s*=\s*["'][^"']+["']/i);
  }
});

test('Brand page download CTAs avoid nested buttons inside anchor links', () => {
  assert.doesNotMatch(body, /<a\b[\s\S]*?<button\b/i);

  const ctaLinks = [...body.matchAll(/<a\b[^>]*\bdownload-button\b[^>]*>([\s\S]*?)<\/a>/gi)];
  assert.equal(ctaLinks.length, 5);

  for (const match of ctaLinks) {
    assert.match(match[0], /\bdownload-button-wrapper\b/);
    assert.match(match[1], /<svg\b[^>]*aria-hidden=["']true["']/i);
  }
});

test('Brand stylesheet styles section h2/h3 headings and anchor download-button focus/hover states', () => {
  assert.match(brandScss, /\.content-body-section\s+h2\b/);
  assert.match(brandScss, /\.content-body-section\s+h3\b/);
  assert.match(brandScss, /\.download-button:focus-visible\b/);
  assert.match(brandScss, /\.download-button:hover[\s\S]*?color:\s*#000;/);
});
