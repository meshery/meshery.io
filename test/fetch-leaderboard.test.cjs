'use strict';

const assert = require('node:assert/strict');
const { test, beforeEach, afterEach } = require('node:test');

const { fetchUsers } = require('../.github/scripts/fetch-leaderboard.js');

const originalFetch = global.fetch;
let calls;

function mockFetch(responses) {
  global.fetch = async (url, options) => {
    calls.push(options);
    return responses.shift();
  };
}

beforeEach(() => { calls = []; });
afterEach(() => { global.fetch = originalFetch; });

test('fetchUsers retries a transient 5xx and passes a timeout signal', async () => {
  mockFetch([
    new Response('unavailable', { status: 503 }),
    Response.json({ directory_items: [{ id: 1 }] }),
  ]);

  const items = await fetchUsers('weekly');

  assert.deepEqual(items, [{ id: 1 }]);
  assert.equal(calls.length, 2);
  assert.ok(calls[0].signal instanceof AbortSignal);
  assert.equal(calls[0].headers['Accept-Encoding'], 'gzip, deflate, br');
});

test('fetchUsers does not retry a non-transient 4xx', async () => {
  mockFetch([new Response('not found', { status: 404 })]);

  await assert.rejects(fetchUsers('weekly'), /404 - not found/);
  assert.equal(calls.length, 1);
});

test('fetchUsers retries when reading a successful response body fails', async () => {
  const broken = new Response('{}');
  broken.text = async () => { throw new Error('terminated'); };
  mockFetch([broken, Response.json({ directory_items: [{ id: 2 }] })]);

  const items = await fetchUsers('weekly');

  assert.deepEqual(items, [{ id: 2 }]);
  assert.equal(calls.length, 2);
});

test('fetchUsers retries when a successful response body is not JSON', async () => {
  mockFetch([
    new Response('<html>error</html>', { status: 200 }),
    Response.json({ directory_items: [{ id: 3 }] }),
  ]);

  const items = await fetchUsers('weekly');

  assert.deepEqual(items, [{ id: 3 }]);
  assert.equal(calls.length, 2);
});

function user(username, posts, likes, solutions) {
  return { user: { username }, post_count: posts, likes_received: likes, solutions };
}

// Serves directory pages sorted by the requested order, like Discourse does.
function mockDirectory(users, pageSize = 2) {
  global.fetch = async (url) => {
    const params = new URL(url).searchParams;
    const order = params.get('order');
    const page = Number(params.get('page'));
    calls.push({ order, page, limit: params.get('limit') });
    const sorted = [...users].sort((a, b) => b[order] - a[order]);
    return Response.json({ directory_items: sorted.slice(page * pageSize, (page + 1) * pageSize) });
  };
}

test('fetchCandidates finds a top scorer who is not near the top by likes', async () => {
  const { fetchCandidates, buildLeaderboard } = require('../.github/scripts/fetch-leaderboard.js');
  mockDirectory([
    user('liked', 0, 3, 0),
    user('also-liked', 0, 2, 0),
    user('liked-once', 0, 1, 0),
    user('prolific', 20, 0, 0),
    user('solver', 0, 0, 5),
  ]);

  const board = buildLeaderboard(await fetchCandidates('weekly'));

  assert.deepEqual(board.map(u => [u.username, u.score]), [
    ['prolific', 20],
    ['solver', 15],
    ['liked', 6],
    ['also-liked', 4],
    ['liked-once', 2],
  ]);
});

test('fetchCandidates stops paging once nobody unseen can score', async () => {
  const { fetchCandidates } = require('../.github/scripts/fetch-leaderboard.js');
  mockDirectory([user('a', 1, 0, 0), user('b', 0, 0, 0), user('c', 0, 0, 0), user('d', 0, 0, 0)]);

  await fetchCandidates('weekly');

  assert.ok(calls.every(call => call.page === 0), JSON.stringify(calls));
});

test('buildLeaderboard drops zero-score and anonymous users and keeps the top 50', () => {
  const { buildLeaderboard } = require('../.github/scripts/fetch-leaderboard.js');
  const items = [user('idle', 0, 0, 0), user('anon42', 9, 9, 9)];
  for (let i = 0; i < 60; i++) items.push(user(`member${String(i).padStart(2, '0')}`, i + 1, 0, 0));

  const board = buildLeaderboard(items);

  assert.equal(board.length, 50);
  assert.equal(board[0].username, 'member59');
  assert.equal(board.at(-1).rank, 50);
  assert.ok(!board.some(u => u.username === 'idle' || u.username === 'anon42'));
});

test('fetchCandidates requests explicit 50-user pages', async () => {
  const { fetchCandidates } = require('../.github/scripts/fetch-leaderboard.js');
  mockDirectory([user('a', 1, 0, 0)]);

  await fetchCandidates('weekly');

  assert.ok(calls.length > 0);
  assert.ok(calls.every(call => call.limit === '50'), JSON.stringify(calls));
});

test('fetchCandidates keeps paging when the cutoff score ties the unseen bound', async () => {
  const { fetchCandidates, buildLeaderboard } = require('../.github/scripts/fetch-leaderboard.js');
  // zzz leads every ordering, so after page 0 the unseen bound equals its
  // score. aaa ties it and wins the username tiebreak, so it must be fetched.
  mockDirectory([user('zzz', 1, 1, 1), user('aaa', 1, 1, 1), user('low', 0, 0, 0)], 1);

  const candidates = await fetchCandidates('weekly', 1);

  assert.ok(calls.some(call => call.page === 1), JSON.stringify(calls));
  assert.equal(buildLeaderboard(candidates)[0].username, 'aaa');
});

test('fetchCandidates warns when the page cap stops paging', async (t) => {
  const { fetchCandidates } = require('../.github/scripts/fetch-leaderboard.js');
  const warn = t.mock.method(console, 'warn', () => {});
  const tied = Array.from({ length: 20 }, (_, i) => user(`tied${i}`, 1, 1, 1));
  mockDirectory(tied, 1);

  await fetchCandidates('weekly', 1);

  assert.equal(Math.max(...calls.map(call => call.page)), 4);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /period=weekly may be incomplete: stopped after 5 pages .* up to 6/);
});
