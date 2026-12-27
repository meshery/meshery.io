'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Liquid } = require('liquidjs');

const layout = fs
  .readFileSync(path.join(__dirname, '../_layouts/page.html'), 'utf8')
  .replace(/^---\n[\s\S]*?\n---\n/, '');

const engine = new Liquid({
  root: path.join(__dirname, '../_includes'),
  jekyllInclude: true,
});
engine.registerFilter('relative_url', (url) => url);

function headings(page) {
  const html = engine.parseAndRenderSync(layout, { page, content: '' });
  return [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((match) => match[1].trim());
}

test('a blog post shows its title as the only h1', () => {
  const post = { collection: 'posts', name: '2024-10-01-post.md', layout: 'post' };

  assert.deepEqual(headings({ ...post, title: 'Meshery v0.7' }), ['Meshery v0.7']);
  assert.deepEqual(headings({ ...post, title: 'Meshery v0.7', subheading: 'Release' }), ['Meshery v0.7']);
});

test('a blog post title is escaped', () => {
  const post = { collection: 'posts', name: 'post.md', title: 'Models <b>&</b> Designs' };

  assert.deepEqual(headings(post), ['Models &lt;b&gt;&amp;&lt;/b&gt; Designs']);
});

test('other pages keep their own heading', () => {
  assert.deepEqual(headings({ name: 'index.html', layout: 'page', title: 'Blog', heading: 'Meshery Blog' }), [
    'Meshery Blog',
  ]);
  assert.deepEqual(headings({ collection: 'models', name: 'Istio', title: 'Istio' }), ['Istio']);
  assert.deepEqual(headings({ collection: 'extensions', name: 'Kanvas', title: 'Kanvas' }), []);
});
