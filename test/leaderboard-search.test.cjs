'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const template = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'leaderboard.html'),
  'utf8'
);
const source = [...template.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)]
  .map((match) => match[1])
  .find((script) => script.includes('function filterLeaderboard'));

assert.ok(source, 'leaderboard filter script not found');

const script = source.replace(
  /var defaultPeriod = \{\{[\s\S]*?\}\};/,
  "var defaultPeriod = 'weekly';"
);

function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function makeElement(id) {
  return {
    id,
    style: {},
    textContent: '',
    value: '',
    listeners: {},
    addEventListener(type, handler) {
      this.listeners[type] = handler;
    },
    querySelector() {
      return null;
    },
  };
}

function parseEntries(html, pattern) {
  return html
    .split(pattern)
    .slice(1)
    .map((chunk) => {
      const match = chunk.match(/class="(?:podium|leaderboard)-username">([\s\S]*?)<\/span>/);
      return {
        style: { display: '' },
        username: match ? decodeEntities(match[1]) : '',
        querySelector(selector) {
          return selector === '.podium-username' || selector === '.leaderboard-username'
            ? { textContent: this.username }
            : null;
        },
      };
    });
}

function createEnvironment(periods) {
  const elements = {
    'leaderboard-data': makeElement('leaderboard-data'),
    'period-select': makeElement('period-select'),
    'leaderboard-filter': makeElement('leaderboard-filter'),
    'leaderboard-empty-state': makeElement('leaderboard-empty-state'),
    'leaderboard-podium': makeElement('leaderboard-podium'),
    'leaderboard-tbody': makeElement('leaderboard-tbody'),
  };
  const wrapper = makeElement('leaderboard-wrapper');

  elements['leaderboard-data'].textContent = JSON.stringify(periods);

  let cards = [];
  let rows = [];
  let podiumHtml = '';
  let tbodyHtml = '';
  Object.defineProperty(elements['leaderboard-podium'], 'innerHTML', {
    get() { return podiumHtml; },
    set(value) {
      podiumHtml = value;
      cards = parseEntries(value, '<div class="podium-card podium-rank-');
    },
  });
  Object.defineProperty(elements['leaderboard-tbody'], 'innerHTML', {
    get() { return tbodyHtml; },
    set(value) {
      tbodyHtml = value;
      rows = parseEntries(value, '<tr class="leaderboard-row">');
    },
  });

  const document = {
    getElementById(id) { return elements[id] || null; },
    querySelector(selector) {
      return selector === '.leaderboard-wrapper' ? wrapper : null;
    },
    querySelectorAll(selector) {
      if (selector === '#leaderboard-table tbody tr') return rows;
      if (selector === '.podium-card') return cards;
      return [];
    },
    createElement() {
      let text = '';
      return {
        set textContent(value) { text = String(value); },
        get innerHTML() { return text; },
      };
    },
  };

  vm.runInNewContext(script, {document});

  return {
    elements,
    get cards() { return cards; },
    get rows() { return rows; },
    filter(value) {
      elements['leaderboard-filter'].value = value;
      elements['leaderboard-filter'].listeners.input.call(elements['leaderboard-filter']);
    },
    visible(entries) {
      return entries.filter((entry) => entry.style.display === '').map((entry) => entry.username);
    },
  };
}

function leaderboardUsers() {
  return [
    { rank: 1, username: 'Alice', likes: 10, posts: 5, solutions: 1, score: 30, avatar: '/a.png', profile_url: '/u/Alice' },
    { rank: 2, username: 'Bob', likes: 8, posts: 4, solutions: 1, score: 24, avatar: '/b.png', profile_url: '/u/Bob' },
    { rank: 3, username: 'Carol', likes: 6, posts: 3, solutions: 0, score: 18, avatar: '/c.png', profile_url: '/u/Carol' },
    { rank: 4, username: 'Dave', likes: 4, posts: 2, solutions: 0, score: 12, avatar: '/d.png', profile_url: '/u/Dave' },
    { rank: 5, username: 'Eve', likes: 2, posts: 1, solutions: 0, score: 6, avatar: '/e.png', profile_url: '/u/Eve' },
  ];
}

test('padded search matches a podium member by trimmed username', () => {
  const env = createEnvironment({ weekly: leaderboardUsers(), monthly: [], yearly: [], all: [] });

  env.filter('  alice  ');

  assert.deepEqual(env.visible(env.cards), ['Alice']);
  assert.deepEqual(env.visible(env.rows), []);
  assert.equal(env.elements['leaderboard-empty-state'].style.display, 'none');
});

test('padded search matches a table member by trimmed username', () => {
  const env = createEnvironment({ weekly: leaderboardUsers(), monthly: [], yearly: [], all: [] });

  env.filter('  dave  ');

  assert.deepEqual(env.visible(env.cards), []);
  assert.deepEqual(env.visible(env.rows), ['Dave']);
  assert.equal(env.elements['leaderboard-empty-state'].style.display, 'none');
});

test('whitespace-only search shows every leaderboard member', () => {
  const env = createEnvironment({ weekly: leaderboardUsers(), monthly: [], yearly: [], all: [] });

  env.filter('   ');

  assert.deepEqual(env.visible(env.cards), ['Alice', 'Bob', 'Carol']);
  assert.deepEqual(env.visible(env.rows), ['Dave', 'Eve']);
  assert.equal(env.elements['leaderboard-empty-state'].style.display, 'none');
});
