'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const includePath = path.join(__dirname, '..', '_includes', 'copy-to-clipboard.html');
const template = fs.readFileSync(includePath, 'utf8');
const gettingStarted = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'getting-started.html'),
  'utf8'
);

const liquid = new Liquid({
  root: path.join(__dirname, '..', '_includes'),
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});

function renderCopyButton(variables) {
  return liquid.parseAndRenderSync(template, variables);
}

test('renders a native button so the copy control is keyboard focusable', () => {
  const html = renderCopyButton({
    include: {
      clipboard_target: '#start-helm-v3',
      clipboard_text: 'helm install meshery meshery/meshery',
    },
  });

  assert.match(html, /<button\b[^>]*type="button"/);
  assert.match(html, /aria-label="Copy to clipboard"/);
  assert.match(html, /data-clipboard-target="#start-helm-v3"/);
  assert.match(html, /color:\s*var\(--brand-color-primary\)/);
  assert.doesNotMatch(html, /<a\b/);
});

test('uses the supplied clipboard label for the accessible name', () => {
  const html = renderCopyButton({
    include: {
      clipboard_target: '#start-helm-v3',
      clipboard_label: 'Copy Helm installation commands',
      clipboard_text: 'helm repo add meshery https://meshery.io/charts/',
    },
  });

  assert.match(html, /aria-label="Copy Helm installation commands"/);
});

test('labels the Helm installation copy control', () => {
  assert.match(
    gettingStarted,
    /include copy-to-clipboard\.html[^%]*clipboard_label="Copy Helm installation commands"/
  );
});
