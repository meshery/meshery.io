'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const featuresPath = path.join(__dirname, '..', 'collections', '_pages', 'features.html');
const raw = fs.readFileSync(featuresPath, 'utf8');
const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
assert.ok(match, 'features.html should have YAML front matter and template body');

const [, frontMatter, templateBody] = match;
const liquid = new Liquid({ strictFilters: true });

function parseScalar(rawVal) {
  const trimmed = rawVal.trim();
  if (!trimmed) return '';
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseFeaturesTable(yamlText) {
  const cards = [];
  let inTable = false;
  let currentCard = null;
  let section = null;
  let currentItem = null;

  for (const rawLine of yamlText.split(/\r?\n/)) {
    if (!inTable) {
      if (/^features_table:\s*$/.test(rawLine)) inTable = true;
      continue;
    }
    if (/^\S/.test(rawLine)) break;

    const cardMatch = rawLine.match(/^ {2}-\s+name:\s*(.*)$/);
    if (cardMatch) {
      currentCard = { name: parseScalar(cardMatch[1]), features: [], call_to_action: null };
      cards.push(currentCard);
      section = null;
      currentItem = null;
      continue;
    }
    if (!currentCard) continue;

    if (/^ {4}features:\s*$/.test(rawLine)) {
      section = 'features';
      currentItem = null;
    } else if (/^ {4}call_to_action:\s*$/.test(rawLine)) {
      section = 'call_to_action';
      currentCard.call_to_action = {};
      currentItem = null;
    } else if (section === 'features') {
      const itemStart = rawLine.match(/^ {6}-\s+([A-Za-z0-9_]+):\s*(.*)$/);
      if (itemStart) {
        currentItem = { [itemStart[1]]: parseScalar(itemStart[2]) };
        currentCard.features.push(currentItem);
      } else if (currentItem) {
        const itemProp = rawLine.match(/^ {8}([A-Za-z0-9_]+):\s*(.*)$/);
        if (itemProp) currentItem[itemProp[1]] = parseScalar(itemProp[2]);
      }
    } else if (section === 'call_to_action') {
      const ctaProp = rawLine.match(/^ {6}([A-Za-z0-9_]+):\s*(.*)$/);
      if (ctaProp) currentCard.call_to_action[ctaProp[1]] = parseScalar(ctaProp[2]);
    }
  }

  return cards;
}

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
  assert.match(html, /border:\s*1px\s+solid\s+grey\s*;/i);
});

test('features front matter links and copy render without empty or truncated items', () => {
  const featuresTable = parseFeaturesTable(frontMatter);
  assert.equal(featuresTable.length, 3);

  const html = liquid.parseAndRenderSync(templateBody, {
    page: { features_table: featuresTable },
    site: { baseurl: '' },
  });

  assert.equal((html.match(/<li\b[^>]*>\s*<\/li>/g) || []).length, 0);
  for (const card of featuresTable) {
    assert.ok(card.call_to_action && card.call_to_action.link);
    assert.doesNotMatch(card.call_to_action.link, /\/tasks\/lifecycle-management/);
    for (const item of card.features) {
      assert.ok(typeof item.text === 'string' && item.text.trim().length > 0);
      assert.notEqual(item.text.trim(), 'Use known cloud native');
    }
  }
});
