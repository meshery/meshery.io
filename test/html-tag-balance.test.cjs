'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');

function stripNonMarkup(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/\{%-?[\s\S]*?-?%\}/g, '')
    .replace(/\{\{[\s\S]*?\}\}/g, '');
}

const checks = [
  { file: '_includes/catalog-help-modal.html', tags: ['a'] },
  { file: '_includes/features.html', tags: ['span'] },
  { file: '_includes/getting-started.html', tags: ['div'] },
  { file: '_includes/home-page.html', tags: ['div'] },
  { file: '_includes/partials/meshmate-members.html', tags: ['div'] },
];

for (const { file, tags } of checks) {
  test(`${file} has balanced ${tags.join(', ')} tags`, () => {
    const content = fs.readFileSync(path.join(repoRoot, file), 'utf8');
    const clean = stripNonMarkup(content);

    for (const tag of tags) {
      const tokenRe = new RegExp(`<(/)?${tag}\\b[^>]*>`, 'gi');
      let depth = 0;
      let match;

      while ((match = tokenRe.exec(clean)) !== null) {
        if (match[1]) {
          assert.ok(depth > 0, `Unexpected closing </${tag}> tag in ${file} at offset ${match.index}`);
          depth -= 1;
        } else if (!match[0].endsWith('/>')) {
          depth += 1;
        }
      }

      assert.equal(depth, 0, `Expected all <${tag}> tags to be closed in ${file}, remaining unclosed depth: ${depth}`);
    }
  });
}
