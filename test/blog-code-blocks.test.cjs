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

// An unclosed block is not rendered as code: the fence shows on the page and
// "--flag" turns into "–flag", so copied commands fail.
test('every code block in a blog post is closed', () => {
  const files = markdownFiles(postsDir);
  assert.ok(files.length > 0, 'no blog posts found');

  const unclosed = files.filter(file => {
    let open = false;
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (open ? /^\s*```\s*$/.test(line) : /^\s*```/.test(line)) open = !open;
    }
    return open;
  });

  assert.deepEqual(unclosed.map(file => path.relative(postsDir, file)), []);
});
