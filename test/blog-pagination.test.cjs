'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const {
  checkBlogPagination,
  extractListedPostUrls,
  readPerPage,
  readPublishedPostUrls,
} = require('../scripts/check-blog-pagination.cjs');

function makeFixture({ posts, perPage = 2, pages }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pagination-check-'));
  const blogDir = path.join(root, 'site', 'blog');
  fs.mkdirSync(path.join(root, 'blog'), { recursive: true });
  fs.mkdirSync(blogDir, { recursive: true });
  fs.writeFileSync(
    path.join(root, 'blog', 'index.html'),
    `---\npaginate:\n  collection: posts\n  per_page: ${perPage}\n  permalink: "/page:num"\n---\n`
  );
  fs.writeFileSync(path.join(blogDir, 'search.json'), JSON.stringify(posts.map((url) => ({ url }))));
  fs.writeFileSync(path.join(blogDir, 'index.html'), pages.index);
  for (const [file, html] of Object.entries(pages.extra || {})) {
    fs.writeFileSync(path.join(blogDir, file), html);
  }
  return { repoRoot: root, siteDir: path.join(root, 'site') };
}

function listing(items) {
  return `<ul class="blog-posts">${items
    .map((href) => `<li class="blog-post">\n\t\t<h2><a href="${href}">Post</a></h2>\n</li>`)
    .join('\n')}</ul>`;
}

function makeRepoFixture(blogIndexSource) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pagination-config-'));
  fs.mkdirSync(path.join(root, 'blog'), { recursive: true });
  fs.writeFileSync(path.join(root, 'blog', 'index.html'), blogIndexSource);
  return root;
}

test('readPerPage uses the blog/index.html override', () => {
  const root = makeRepoFixture(
    '---\npaginate:\n  collection: posts\n  per_page: 4\n  permalink: "/page:num"\n---\n'
  );
  assert.equal(readPerPage(root), 4);
});

test('readPerPage tolerates blank lines and trailing comments in the override block', () => {
  const root = makeRepoFixture(
    '---\npaginate:\n\n  collection: posts\n  # posts shown per page\n  per_page: 6 # posts per page\n---\n'
  );
  assert.equal(readPerPage(root), 6);
});

test('readPublishedPostUrls rejects entries without a url', () => {
  const { siteDir } = makeFixture({
    posts: ['/blog/a/'],
    perPage: 2,
    pages: { index: listing(['/blog/a/']) },
  });
  fs.writeFileSync(
    path.join(siteDir, 'blog', 'search.json'),
    JSON.stringify([{ url: '/blog/a/' }, { title: 'missing url' }])
  );
  assert.throws(() => readPublishedPostUrls(siteDir), /has no url/);
});

test('readPublishedPostUrls rejects duplicate urls', () => {
  const { siteDir } = makeFixture({
    posts: ['/blog/a/'],
    perPage: 2,
    pages: { index: listing(['/blog/a/']) },
  });
  fs.writeFileSync(
    path.join(siteDir, 'blog', 'search.json'),
    JSON.stringify([{ url: '/blog/a/' }, { url: '/blog/a/' }])
  );
  assert.throws(() => readPublishedPostUrls(siteDir), /duplicate post url/);
});

test('extractListedPostUrls ignores sidebar archive links', () => {
  const html = `
    <ul class="blog-posts">
      <li class="blog-post">
        <h2><a href="/blog/2024/01/first/
">First</a></h2>
      </li>
    </ul>
    <ul class="archive-posts">
      <li><a href="/blog/2020/05/old/">Old</a></li>
    </ul>`;
  assert.deepEqual(extractListedPostUrls(html), ['/blog/2024/01/first/']);
});

test('passes when every published post is listed and page count matches', () => {
  const { repoRoot: fixtureRoot, siteDir } = makeFixture({
    posts: ['/blog/a/', '/blog/b/', '/blog/c/'],
    perPage: 2,
    pages: {
      index: listing(['/blog/a/', '/blog/b/']),
      extra: { 'page2.html': listing(['/blog/c/']) },
    },
  });
  const result = checkBlogPagination({ repoRoot: fixtureRoot, siteDir });
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.equal(result.expectedPages, 2);
  assert.equal(result.actualPages, 2);
});

test('fails when pagination stops early and names the unreachable posts', () => {
  const { repoRoot: fixtureRoot, siteDir } = makeFixture({
    posts: ['/blog/a/', '/blog/b/', '/blog/c/', '/blog/d/', '/blog/e/'],
    perPage: 2,
    pages: {
      index: listing(['/blog/a/', '/blog/b/']),
      extra: { 'page2.html': listing(['/blog/c/', '/blog/d/']) },
    },
  });
  const result = checkBlogPagination({ repoRoot: fixtureRoot, siteDir });
  assert.equal(result.ok, false);
  assert.equal(result.expectedPages, 3);
  assert.equal(result.actualPages, 2);
  const output = result.errors.join('\n');
  assert.match(output, /missing blog listing page 3 of 3/);
  assert.match(output, /unreachable published posts \(1\)/);
  assert.match(output, /\/blog\/e\//);
});

test('fails when a post is listed twice across pages', () => {
  const { repoRoot: fixtureRoot, siteDir } = makeFixture({
    posts: ['/blog/a/', '/blog/b/'],
    perPage: 1,
    pages: {
      index: listing(['/blog/a/']),
      extra: { 'page2.html': listing(['/blog/a/']), 'page3.html': listing(['/blog/b/']) },
    },
  });
  const result = checkBlogPagination({ repoRoot: fixtureRoot, siteDir });
  assert.equal(result.ok, false);
  assert.match(result.errors.join('\n'), /posts listed more than once/);
});
