'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const layout = fs.readFileSync(
  path.join(__dirname, '..', '_layouts', 'page.html'),
  'utf8'
).replace(/^---\n[\s\S]*?\n---\n/, '');

const liquid = new Liquid({ strictFilters: true });
liquid.registerFilter('relative_url', (url) => url);
liquid.registerFilter('markdownify', (str) => {
  const text = String(str || '');
  return text
    .replace(/^#{1,6}\s+(.*)$/gm, '<h3>$1</h3>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
});
liquid.registerFilter('strip_html', (str) => String(str || '').replace(/<[^>]*>/g, ''));
liquid.registerFilter('normalize_whitespace', (str) => String(str || '').replace(/\s+/g, ' '));

function renderLayout(page) {
  return liquid.parseAndRenderSync(layout, {
    page: { layout: 'page', ...page },
    content: '',
  });
}

test('catalog description summary keeps literal + and % and strips markdown', () => {
  const html = renderLayout({
    collection: 'catalog',
    name: 'ELK + Kafka 100%',
    description: 'ELK + Kafka 90+ (100% uptime)\n\n### **Notes** [Docs](https://example.com)',
  });

  const summary = html.match(/<p class="subtext">([\s\S]*?)<\/p>/)[1];
  assert.equal(summary, 'ELK + Kafka 90+ (100% uptime) Notes Docs');
});

test('filters description summary also decodes markdown without double url-decoding', () => {
  const html = renderLayout({
    collection: 'filters',
    name: 'Filter + 50%',
    description: 'Use **50%+** of CPU',
  });

  assert.match(html, /<p class="subtext">Use 50%\+ of CPU<\/p>/);
});

test('non-catalog page descriptions are left unchanged', () => {
  const html = renderLayout({
    name: 'Welcome',
    description: 'A + B 100% **bold**',
  });

  assert.match(html, /<p class="subtext">A \+ B 100% \*\*bold\*\*<\/p>/);
});
