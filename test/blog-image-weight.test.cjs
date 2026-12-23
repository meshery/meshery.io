'use strict';

// Blog listing pages show six posts with their featured images. Original
// screenshots of up to 5120x2880 made /blog/ a 10 MB download (#3541). These
// tests keep featured images small, and keep the listing lazy-loading them with
// their size reserved.

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const yaml = require('js-yaml');

const root = path.join(__dirname, '..');
const postsDir = path.join(root, 'collections', '_posts');
const MAX_FEATURED_IMAGE_KB = 300;

function frontMatter(file) {
  const match = fs.readFileSync(file, 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return match ? yaml.load(match[1]) || {} : {};
}

// `featured-image` is a path, or a map with `dark` and `light` paths.
function featuredImages(data) {
  const image = data['featured-image'];
  const images = image && typeof image === 'object' ? [image.dark, image.light] : [image];
  return [...images, data['featured-image-light']].filter(Boolean).map((src) => src.trim());
}

test(`featured images of blog posts exist and are at most ${MAX_FEATURED_IMAGE_KB} kB`, () => {
  const posts = fs
    .readdirSync(postsDir, { recursive: true })
    .filter((file) => /\.(md|markdown|html)$/.test(file));
  const problems = [];
  let checked = 0;

  for (const post of posts) {
    for (const src of featuredImages(frontMatter(path.join(postsDir, post)))) {
      if (/^https?:/.test(src)) continue;
      checked += 1;
      const file = path.join(root, src);
      if (!fs.existsSync(file)) {
        problems.push(`${post}: ${src} does not exist`);
        continue;
      }
      const kB = Math.round(fs.statSync(file).size / 1000);
      if (kB > MAX_FEATURED_IMAGE_KB) problems.push(`${post}: ${src} is ${kB} kB`);
    }
  }

  assert.ok(checked > 0, 'no featured images found');
  assert.deepEqual(
    problems,
    [],
    'Resize the image to at most 1600 px wide and save it as WebP to get under the limit',
  );
});

const bundleBase = path.join(root, 'vendor', 'bundle', 'ruby');
const vendorGems = fs.existsSync(bundleBase)
  ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
  : [];
const rubyEnv = {
  ...process.env,
  GEM_PATH: [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter),
};
const hasJekyll =
  spawnSync('ruby', ['-e', 'require "jekyll"; require "fastimage"'], { env: rubyEnv }).status === 0;

// The PNG signature and IHDR chunk, which is all that is needed to read a size.
function pngHeader(width, height) {
  const header = Buffer.from('89504e470d0a1a0a0000000d4948445200000000000000000806000000', 'hex');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
}

const renderProgram = `
  require "json"
  require "jekyll"

  input = JSON.parse(STDIN.read)
  Dir[File.join(input["root"], "_plugins", "image_size.rb")].each { |plugin| require plugin }
  config = Jekyll.configuration("source" => input["source"], "quiet" => true, "disable_disk_cache" => true)
  Jekyll.logger.log_level = :warn
  site = Jekyll::Site.new(config)
  template = Liquid::Template.parse("{% include list-posts.html posts=posts %}")
  print template.render!({ "posts" => input["posts"] }, registers: { site: site, page: {} })
`;

function renderListing(posts, images) {
  const source = fs.mkdtempSync(path.join(os.tmpdir(), 'blog-listing-'));
  try {
    fs.cpSync(path.join(root, '_includes'), path.join(source, '_includes'), { recursive: true });
    for (const [name, [width, height]] of Object.entries(images)) {
      fs.writeFileSync(path.join(source, name), pngHeader(width, height));
    }
    const result = spawnSync('ruby', ['-e', renderProgram], {
      env: rubyEnv,
      encoding: 'utf8',
      input: JSON.stringify({ root, source, posts }),
    });
    assert.equal(result.status, 0, result.stderr);
    return {
      images: result.stdout.match(/<img[^>]*class="featured-image[^>]*>/g) || [],
      warnings: result.stderr.split('\n').filter((line) => line.includes('Image size:')),
    };
  } finally {
    fs.rmSync(source, { recursive: true, force: true });
  }
}

const post = (title, image) => ({ title, url: `/blog/${title}/`, date: '2026-01-01', ...image });

test('blog listing lazy-loads images after the first and reserves their size', { skip: !hasJekyll }, () => {
  const { images, warnings } = renderListing(
    [
      post('first', { 'featured-image': '/first.png' }),
      post('themed', { 'featured-image': '/dark.png', 'featured-image-light': '/light.png' }),
      post('plain', { 'featured-image': '/plain.png' }),
    ],
    { 'first.png': [1600, 900], 'dark.png': [800, 600], 'light.png': [800, 600], 'plain.png': [640, 480] },
  );

  assert.equal(images.length, 3);
  const [first, themed, plain] = images;

  assert.doesNotMatch(first, /loading=/, 'the first image is visible on load and must not be lazy');
  assert.match(first, /\sfetchpriority="high"/);
  for (const image of [themed, plain]) {
    assert.match(image, /\sloading="lazy"/);
    assert.doesNotMatch(image, /fetchpriority=/);
  }

  assert.match(first, /\swidth="1600" height="900"/);
  assert.match(themed, /\swidth="800" height="600"/);
  assert.match(plain, /\swidth="640" height="480"/);
  assert.deepEqual(warnings, []);
});

test('a themed first image is prioritized too', { skip: !hasJekyll }, () => {
  const { images } = renderListing(
    [post('themed', { 'featured-image': '/dark.png', 'featured-image-light': '/light.png' })],
    { 'dark.png': [800, 600], 'light.png': [800, 600] },
  );

  assert.equal(images.length, 1);
  assert.match(images[0], /\sfetchpriority="high"/);
  assert.doesNotMatch(images[0], /loading=/);
});

test('a local image that is not found logs a build warning', { skip: !hasJekyll }, () => {
  const { images, warnings } = renderListing(
    [
      post('typo', { 'featured-image': '/missing.png' }),
      post('encoded', { 'featured-image': '/my%20image.png' }),
      post('external', { 'featured-image': 'https://example.com/a.png' }),
      post('protocol-relative', { 'featured-image': '//example.com/b.png' }),
    ],
    { 'my image.png': [640, 480] },
  );

  assert.equal(images.length, 4);
  for (const image of images) assert.doesNotMatch(image, /\s(width|height)=/);
  assert.equal(warnings.length, 2, warnings.join('\n'));
  assert.match(warnings[0], /\/missing\.png is not a file/);
  assert.match(warnings[1], /\/my%20image\.png is not a file/);
});

test('blog listing styles come before the posts they lay out', () => {
  const page = fs.readFileSync(path.join(root, 'blog', 'index.html'), 'utf8');
  const styles = page.indexOf('<style>');
  const content = page.indexOf('<div class="blog-container">');

  assert.ok(styles !== -1 && content !== -1);
  assert.ok(
    styles < content,
    'styles after the content let the posts paint without their layout, and the page jumps',
  );
});
