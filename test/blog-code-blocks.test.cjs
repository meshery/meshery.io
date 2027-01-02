const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const postsDir = path.join(__dirname, '..', 'collections', '_posts');

function markdownFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(file);
    return entry.name.endsWith('.md') ? [file] : [];
  });
}

// A block closes with the same marker as it opened with, at least as long, so
// a longer fence or a ~~~ fence can show a ``` example inside it.
function hasUnclosedCodeBlock(markdown) {
  let fence = null;
  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (!match) continue;
    const [, marker, rest] = match;
    if (!fence) {
      // ```code``` on one line is inline code, not a fence
      if (marker[0] === '~' || !rest.includes('`')) fence = marker;
    } else if (marker[0] === fence[0] && marker.length >= fence.length && !rest.trim()) {
      fence = null;
    }
  }
  return fence !== null;
}

test('longer and tilde fences can contain a fence example', () => {
  const closed = [
    '```shell\nls\n```',
    '````markdown\n```shell\nls\n```\n````',
    '````markdown\n```\n````',
    '~~~\n```\n~~~',
    '```ls``` lists files',
  ];
  const unclosed = ['```shell\nls', '````\nls\n```', '~~~\nls\n```'];

  for (const markdown of closed) assert.equal(hasUnclosedCodeBlock(markdown), false, markdown);
  for (const markdown of unclosed) assert.equal(hasUnclosedCodeBlock(markdown), true, markdown);
});

// An unclosed block is not rendered as code: the fence shows on the page and
// "--flag" turns into "–flag", so copied commands fail.
test('every code block in a blog post is closed', () => {
  const files = markdownFiles(postsDir);
  assert.ok(files.length > 0, 'no blog posts found');

  const unclosed = files.filter(file => hasUnclosedCodeBlock(fs.readFileSync(file, 'utf8')));

  assert.deepEqual(unclosed.map(file => path.relative(postsDir, file)), []);
});
