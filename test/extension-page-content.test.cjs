'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Liquid } = require('liquidjs');

const root = path.join(__dirname, '..');
const layout = fs
  .readFileSync(path.join(root, '_layouts', 'single-page-extension.html'), 'utf8')
  .replace(/^---\n[\s\S]*?\n---\n/, '');
const catalogStyles = fs.readFileSync(path.join(root, '_sass', 'catalog.scss'), 'utf8');

const engine = new Liquid({ root: path.join(root, '_includes'), jekyllInclude: true });
engine.registerFilter('relative_url', (url) => url);
engine.registerFilter('url_decode', (text) => decodeURIComponent(String(text ?? '')));

const page = {
  name: 'Adapter <for> Istio',
  title: 'Adapter Istio',
  extensionInfo: 'About the adapter.',
  extensionCaveats: '- First feature.\n- Last feature.',
};
const render = (data) => engine.parseAndRenderSync(layout, { site: { baseurl: '' }, page: data });
const html = render(page);

test('an extension page shows the escaped extension name as its only h1', () => {
  const headings = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((match) => match[1]);

  assert.deepEqual(headings, ['Adapter &lt;for&gt; Istio']);
});

test('an extension page without a name has no empty h1', () => {
  assert.doesNotMatch(render({ ...page, name: undefined }), /<h1/);
});

test('the description and features are not cut off by a line clamp', () => {
  // The clamp suits the cards and modals. This page has no control to expand it.
  assert.match(catalogStyles, /\.contentdata \{[^}]*-webkit-line-clamp/);
  for (const text of ['About the adapter.', '- Last feature.']) {
    const paragraph = html.match(/<p[^>]*>[^<]*(?:<br \/>[^<]*)*<\/p>/g).find((match) => match.includes(text));
    assert.ok(paragraph, `"${text}" is on the page`);
    assert.doesNotMatch(paragraph, /contentdata/);
  }
});
