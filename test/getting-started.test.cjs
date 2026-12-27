'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

// Commented-out cards, such as KinD, are not on the page and are ignored.
const source = fs
  .readFileSync(path.join(__dirname, '..', '_includes', 'getting-started.html'), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '');

const snippets = [
  ...source.matchAll(
    /<code class="code-box">([\s\S]*?)<\/code>\s*\{% include copy-to-clipboard\.html clipboard_target="#([^"]+)" clipboard_text="([^"]*)" %\}/g
  ),
].map(([, shown, id, copied]) => ({ id, shown: commandLines(shown), copied: commandLines(copied) }));

// Ignore indentation and the "$" prompt, which are shown but not copied.
function commandLines(text) {
  return text
    .split('\n')
    .map((line) => line.trim().replace(/^\$\s*/, ''))
    .filter(Boolean);
}

test('every Getting Started command has a copy button', () => {
  assert.ok(snippets.length > 0);
  assert.equal(snippets.length, source.match(/class="code-box"/g).length);
});

test('Getting Started IDs are unique and every copy button targets one of them', () => {
  const ids = [...source.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(
    ids.filter((id, index) => ids.indexOf(id) !== index),
    []
  );
  for (const { id } of snippets) {
    assert.ok(ids.includes(id), id);
  }
});

test('Getting Started copy buttons copy the command that is shown', () => {
  for (const { id, shown, copied } of snippets) {
    assert.deepEqual(copied, shown, id);
  }
});

test('Getting Started does not use the deprecated "mesheryctl system config"', () => {
  assert.doesNotMatch(source, /mesheryctl\s+system\s+config\b/);
});

test('managed Kubernetes and Minikube cards deploy Meshery to the current cluster', () => {
  for (const id of ['start-aks', 'start-eks', 'start-gke', 'start-minikube']) {
    const snippet = snippets.find((entry) => entry.id === id);
    assert.deepEqual(snippet?.shown, ['mesheryctl system start -p kubernetes'], id);
  }
});
