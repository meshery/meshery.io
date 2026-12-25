'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const tocSource = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'toc.js'), 'utf8');

function createMockElement(tagName, props = {}) {
  return {
    tagName: String(tagName || 'div').toUpperCase(),
    id: props.id ?? '',
    href: '',
    style: {},
    children: [],
    _textContent: props.textContent ?? '',
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    get textContent() {
      return this._textContent;
    },
    set textContent(val) {
      this._textContent = String(val ?? '');
      if (val === '') this.children = [];
    },
  };
}

function loadToc({ headings = [], existingElementsWithId = [], hasContent = true, hasToc = true } = {}) {
  const toc = hasToc ? createMockElement('div', { id: 'toc' }) : null;
  const content = hasContent
    ? {
        querySelectorAll(sel) {
          assert.equal(sel, 'h2, h3');
          return headings;
        },
      }
    : null;

  const fakeDoc = {
    createElement: createMockElement,
    addEventListener() {},
    querySelector(sel) {
      if (sel === '#content') return content;
      if (sel === '#toc') return toc;
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '[id]') {
        return [...existingElementsWithId, ...headings.filter((h) => h.id)];
      }
      return [];
    },
  };

  const sandbox = { document: fakeDoc, module: { exports: {} }, exports: {} };
  vm.runInNewContext(tocSource, sandbox);
  return { generateTableOfContents: sandbox.module.exports.generateTableOfContents, toc };
}

test('preserves existing heading IDs and avoids collisions when generating fallback IDs', () => {
  const h1 = createMockElement('h2', { id: 'project-azure', textContent: 'Azure Support' });
  const h2 = createMockElement('h3', { id: 'toc-1', textContent: 'Reserved Anchor' });
  const h3 = createMockElement('h3', { id: '', textContent: 'Missing ID' });
  const h4 = createMockElement('h3', { id: '   ', textContent: 'Whitespace ID' });
  const outside = createMockElement('div', { id: 'toc-0' });

  const { generateTableOfContents, toc } = loadToc({
    headings: [h1, h2, h3, h4],
    existingElementsWithId: [outside],
  });

  generateTableOfContents('#content', '#toc');

  assert.equal(h1.id, 'project-azure');
  assert.equal(h2.id, 'toc-1');
  assert.equal(h3.id, 'toc-2');
  assert.equal(h4.id, 'toc-3');

  assert.equal(toc.children.length, 2);
  assert.equal(toc.children[0].tagName, 'H2');
  assert.equal(toc.children[0].textContent, 'Table of Contents');

  const items = toc.children[1].children;
  assert.equal(items.length, 4);
  assert.deepEqual(
    items.map((li) => ({
      href: li.children[0].href,
      text: li.children[0].textContent,
      marginLeft: li.style.marginLeft,
    })),
    [
      { href: '#project-azure', text: 'Azure Support', marginLeft: '0px' },
      { href: '#toc-1', text: 'Reserved Anchor', marginLeft: '10px' },
      { href: '#toc-2', text: 'Missing ID', marginLeft: '10px' },
      { href: '#toc-3', text: 'Whitespace ID', marginLeft: '10px' },
    ]
  );

  // Calling again is idempotent.
  generateTableOfContents('#content', '#toc');
  assert.deepEqual(
    [h1.id, h2.id, h3.id, h4.id],
    ['project-azure', 'toc-1', 'toc-2', 'toc-3']
  );
  assert.equal(toc.children[1].children.length, 4);
});

test('clears #toc and renders nothing when #content has no h2/h3 headings', () => {
  const { generateTableOfContents, toc } = loadToc({ headings: [] });
  toc.appendChild(createMockElement('h2', { textContent: 'Stale Heading' }));

  generateTableOfContents('#content', '#toc');

  assert.equal(toc.textContent, '');
  assert.equal(toc.children.length, 0);
});

test('returns early when #content or #toc is missing', () => {
  const missingContent = loadToc({ hasContent: false, hasToc: true });
  missingContent.toc.appendChild(createMockElement('p', { textContent: 'Existing' }));
  missingContent.generateTableOfContents('#content', '#toc');
  assert.equal(missingContent.toc.children.length, 1);

  const missingToc = loadToc({ hasContent: true, hasToc: false });
  assert.doesNotThrow(() => missingToc.generateTableOfContents('#content', '#toc'));
});

test('preserves raw heading text without HTML interpretation', () => {
  const heading = createMockElement('h2', {
    id: 'safe-id',
    textContent: '<img src=x onerror=alert(1)>',
  });
  const { generateTableOfContents, toc } = loadToc({ headings: [heading] });

  generateTableOfContents('#content', '#toc');

  const anchor = toc.children[1].children[0].children[0];
  assert.equal(anchor.href, '#safe-id');
  assert.equal(anchor.textContent, '<img src=x onerror=alert(1)>');
  assert.equal(anchor.children.length, 0);
});

test('preserves padded heading IDs and URL-encodes the fragment', () => {
  const padded = createMockElement('h2', { id: ' foo ', textContent: 'Padded' });
  const plain = createMockElement('h3', { id: 'foo', textContent: 'Plain' });
  const { generateTableOfContents, toc } = loadToc({ headings: [padded, plain] });

  generateTableOfContents('#content', '#toc');

  assert.equal(padded.id, ' foo ');
  assert.equal(plain.id, 'foo');
  assert.equal(toc.children[1].children[0].children[0].href, '#%20foo%20');
  assert.equal(toc.children[1].children[1].children[0].href, '#foo');
});

test('falls back to raw ID fragment when encoded ID is already used by another element', () => {
  const heading = createMockElement('h2', { id: 'a/b', textContent: 'Slash ID' });
  const colliding = createMockElement('div', { id: 'a%2Fb' });

  const withCollision = loadToc({
    headings: [heading],
    existingElementsWithId: [colliding],
  });
  withCollision.generateTableOfContents('#content', '#toc');
  assert.equal(heading.id, 'a/b');
  assert.equal(withCollision.toc.children[1].children[0].children[0].href, '#a/b');

  const withoutCollision = loadToc({ headings: [heading] });
  withoutCollision.generateTableOfContents('#content', '#toc');
  assert.equal(withoutCollision.toc.children[1].children[0].children[0].href, '#a%2Fb');
});
