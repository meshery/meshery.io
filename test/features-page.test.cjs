'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const featuresPath = path.join(__dirname, '..', 'collections', '_pages', 'features.html');
const raw = fs.readFileSync(featuresPath, 'utf8');
const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
assert.ok(match, 'features.html should have YAML front matter and template body');

const [, frontMatter, templateBody] = match;
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
const liquid = new Liquid({ strictFilters: true });

test('features template omits empty list items, literal backticks, and invalid inline CSS', () => {
  const html = liquid.parseAndRenderSync(templateBody, {
    page: {
      features_table: [
        {
          name: 'Sample',
          features: [
            { text: 'Valid item', highlight: false, featureli: true },
            { text: '', highlight: null },
            { text: '   ', highlight: false },
            { text: null, highlight: false },
          ],
          call_to_action: { link: 'https://docs.meshery.io/guides/configuration-management', text: 'Learn more' },
        },
      ],
    },
    site: { baseurl: '' },
  });

  assert.equal((html.match(/<li\b[^>]*>\s*<\/li>/g) || []).length, 0);
  assert.match(html, /<code>mesheryctl<\/code>/);
  assert.doesNotMatch(html, /`mesheryctl`/);
  assert.doesNotMatch(html, /color:\s*b\b/i);
  assert.doesNotMatch(html, /border:\s*1px\s*;/i);
});

test('features front matter links and copy render without empty or truncated items', { skip: !hasRuby }, () => {
  const rubyRes = spawnSync(
    'ruby',
    ['-e', 'require "yaml"; require "json"; puts JSON.generate(YAML.safe_load(STDIN.read))'],
    { input: frontMatter, encoding: 'utf8' }
  );
  assert.equal(rubyRes.status, 0, rubyRes.stderr || rubyRes.stdout);

  const page = JSON.parse(rubyRes.stdout);
  const html = liquid.parseAndRenderSync(templateBody, { page, site: { baseurl: '' } });

  assert.equal((html.match(/<li\b[^>]*>\s*<\/li>/g) || []).length, 0);
  for (const card of page.features_table) {
    assert.ok(card.call_to_action && card.call_to_action.link);
    assert.doesNotMatch(card.call_to_action.link, /\/tasks\/lifecycle-management/);
    for (const item of card.features) {
      assert.ok(typeof item.text === 'string' && item.text.trim().length > 0);
      assert.notEqual(item.text.trim(), 'Use known cloud native');
    }
  }
});
