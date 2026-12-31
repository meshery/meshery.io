'use strict';

// Fails when the generated blog index stops before every published post.
// Regression guard for meshery/meshery.io#3154 / #3532: octopress-paginate caps
// pagination at 5 pages by default, which silently left older posts with no path
// through the blog listing.

const fs = require('node:fs');
const path = require('node:path');

const REPO_ROOT = path.join(__dirname, '..');

function frontMatter(source) {
  const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? match[1] : '';
}

function blockNumber(yaml, blockName, key) {
  const lines = yaml.split(/\r?\n/);
  const blockStart = lines.findIndex((line) =>
    new RegExp(`^${blockName}:[ \\t]*(?:#.*)?$`).test(line)
  );
  if (blockStart === -1) return null;
  const valuePattern = new RegExp(`^[ \\t]+${key}:[ \\t]*(\\d+)[ \\t]*(?:#.*)?$`);
  for (let i = blockStart + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^[ \t]*(?:#.*)?$/.test(line)) continue;
    if (!/^[ \t]/.test(line)) break;
    const match = line.match(valuePattern);
    if (match) return Number(match[1]);
  }
  return null;
}

function readPerPage(repoRoot = REPO_ROOT) {
  const blogIndex = fs.readFileSync(path.join(repoRoot, 'blog', 'index.html'), 'utf8');
  const override = blockNumber(frontMatter(blogIndex), 'paginate', 'per_page');
  if (override !== null) {
    if (override < 1) throw new Error('blog/index.html sets paginate.per_page to a non-positive value');
    return override;
  }
  const config = fs.readFileSync(path.join(repoRoot, '_config.yml'), 'utf8');
  const siteWide = blockNumber(config, 'pagination', 'per_page');
  if (siteWide === null || siteWide < 1) {
    throw new Error('Could not determine the blog page size from blog/index.html or _config.yml');
  }
  return siteWide;
}

function readPublishedPostUrls(siteDir) {
  const searchFile = path.join(siteDir, 'blog', 'search.json');
  let entries;
  try {
    entries = JSON.parse(fs.readFileSync(searchFile, 'utf8'));
  } catch (error) {
    throw new Error(`Could not read published posts from ${searchFile}: ${error.message}`);
  }
  if (!Array.isArray(entries)) throw new Error(`${searchFile} is not a JSON array`);
  const urls = [];
  const seen = new Set();
  const duplicates = new Set();
  entries.forEach((entry, index) => {
    const url = String((entry && entry.url) || '').trim();
    if (!url) throw new Error(`${searchFile} entry ${index} has no url`);
    if (seen.has(url)) duplicates.add(url);
    seen.add(url);
    urls.push(url);
  });
  if (duplicates.size > 0) {
    throw new Error(`${searchFile} has duplicate post url(s): ${[...duplicates].join(', ')}`);
  }
  return urls;
}

function findListingPages(siteDir) {
  const blogDir = path.join(siteDir, 'blog');
  const pages = new Map();
  const indexFile = path.join(blogDir, 'index.html');
  if (fs.existsSync(indexFile)) pages.set(1, indexFile);
  if (!fs.existsSync(blogDir)) return pages;

  for (const entry of fs.readdirSync(blogDir, { withFileTypes: true })) {
    const numbered = entry.name.match(/^page(\d+)(?:\.html)?$/);
    if (!numbered) continue;
    const pageNumber = Number(numbered[1]);
    if (pageNumber < 2) continue;
    const file = entry.isDirectory()
      ? path.join(blogDir, entry.name, 'index.html')
      : path.join(blogDir, entry.name);
    if (fs.existsSync(file)) pages.set(pageNumber, file);
  }
  return pages;
}

// Only links inside the paginated post list count. The sidebar archive and
// category lists also link every post and would hide a pagination regression.
function extractListedPostUrls(html) {
  const urls = [];
  const pattern = /<li class="blog-post">\s*<h2>\s*<a href="([^"]+)"/g;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    urls.push(match[1].replace(/\s+/g, '').replace(/&amp;/g, '&'));
  }
  return urls;
}

function checkBlogPagination({ repoRoot = REPO_ROOT, siteDir = path.join(repoRoot, '_site') } = {}) {
  const errors = [];
  const perPage = readPerPage(repoRoot);
  const published = readPublishedPostUrls(siteDir);
  const expectedPages = published.length === 0 ? 0 : Math.ceil(published.length / perPage);
  const listingPages = findListingPages(siteDir);
  const actualPageNumbers = [...listingPages.keys()].sort((a, b) => a - b);
  const actualPages = actualPageNumbers.length;

  if (!listingPages.has(1)) errors.push('blog/index.html was not generated');

  for (let page = 1; page <= expectedPages; page++) {
    if (listingPages.has(page)) continue;
    const file = page === 1 ? 'blog/index.html' : `blog/page${page}.html`;
    errors.push(`missing blog listing page ${page} of ${expectedPages} (${file})`);
  }
  if (actualPages !== expectedPages) {
    errors.push(
      `generated ${actualPages} blog listing page(s), expected ${expectedPages} ` +
        `for ${published.length} published posts at ${perPage} per page`
    );
  }
  for (const page of actualPageNumbers) {
    if (page > expectedPages) errors.push(`unexpected extra blog listing page ${page}`);
  }

  const seen = new Map();
  for (const page of actualPageNumbers) {
    const html = fs.readFileSync(listingPages.get(page), 'utf8');
    for (const url of extractListedPostUrls(html)) {
      const pages = seen.get(url) || [];
      pages.push(page);
      seen.set(url, pages);
    }
  }

  const unreachable = published.filter((url) => !seen.has(url));
  const duplicated = [...seen.entries()]
    .filter(([, pages]) => pages.length > 1)
    .map(([url]) => url);
  if (unreachable.length > 0) {
    errors.push(`unreachable published posts (${unreachable.length}):\n  ${unreachable.join('\n  ')}`);
  }
  if (duplicated.length > 0) {
    errors.push(`posts listed more than once (${duplicated.length}):\n  ${duplicated.join('\n  ')}`);
  }

  return { ok: errors.length === 0, errors, publishedCount: published.length, perPage, expectedPages, actualPages };
}

function main() {
  const siteDir = path.resolve(process.argv[2] || path.join(REPO_ROOT, '_site'));
  try {
    const result = checkBlogPagination({ repoRoot: REPO_ROOT, siteDir });
    if (!result.ok) {
      console.error('Blog pagination check failed:');
      for (const error of result.errors) console.error(`- ${error}`);
      process.exitCode = 1;
      return;
    }
    console.log(
      `Blog pagination OK: ${result.publishedCount} published posts across ` +
        `${result.expectedPages} pages (${result.perPage} per page).`
    );
  } catch (error) {
    console.error(`Blog pagination check failed: ${error.message}`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = {
  checkBlogPagination,
  extractListedPostUrls,
  findListingPages,
  readPerPage,
  readPublishedPostUrls,
};
