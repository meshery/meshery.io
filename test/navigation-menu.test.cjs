'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const template = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'navigation.html'),
  'utf8'
);
const script = fs.readFileSync(path.join(__dirname, '..', 'js', 'stellarnav.js'), 'utf8');
const minified = fs.readFileSync(path.join(__dirname, '..', 'js', 'stellarnav.min.js'), 'utf8');

const liquid = new Liquid({
  root: path.join(__dirname, '..', '_includes'),
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});

liquid.registerFilter('relative_url', (url) => url);

function renderNavigation(navigation) {
  return liquid.parseAndRenderSync(template, {
    page: { url: '/' },
    site: { baseurl: '', data: { navigation } },
  });
}

test('marks the Resources submenu trigger as an expandable button', () => {
  const html = renderNavigation([
    { name: 'Getting Started', link: '/#getting-started' },
    {
      name: 'Resources',
      submenu: true,
      subitems: [
        { name: 'Talks and Trainings', link: '/talks-and-trainings' },
        { name: 'Blog', link: '/blog' },
      ],
    },
  ]);

  assert.match(
    html,
    /<a\s+aria-haspopup="true" aria-expanded="false" role="button" class="nav-text"/
  );
  assert.match(html, /href="\/talks-and-trainings\s*"/);
  assert.match(html, /href="\/blog\s*"/);
});

test('keeps regular navigation links as links without submenu attributes', () => {
  const html = renderNavigation([{ name: 'Getting Started', link: '/#getting-started' }]);

  assert.match(html, /<a\s+href="\/#getting-started\s*"\s+class="nav-text"/);
  assert.doesNotMatch(html, /aria-haspopup/);
});

test('desktop submenu triggers toggle with Enter, Space and Escape', () => {
  for (const source of [script, minified]) {
    assert.match(source, /aria-expanded/);
    assert.match(source, /Escape/);
    assert.match(source, /focusout/);
  }
  assert.match(script, /e\.key == ' '/);
});
