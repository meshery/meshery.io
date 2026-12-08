const fs = require('node:fs/promises');
const path = require('node:path');

const BASE_URL = 'https://discuss.meshery.io/directory_items.json';
const PERIODS = ['weekly', 'monthly', 'yearly', 'all'];
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 1000;
const LEADERBOARD_SIZE = 50;
// The score combines all three stats, so candidates come from each ordering.
const ORDERS = ['likes_received', 'post_count', 'solutions'];
// 50 is the largest page size the directory endpoint accepts, so the page
// cap covers the top 250 users in each ordering.
const PAGE_SIZE = 50;
const MAX_PAGES = 5;

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

async function fetchUsers(period, order = 'likes_received', page = 0) {
  const headers = {
    'User-Agent': 'meshery-leaderboard-bot/1.0',
    'Accept': 'application/json',
    'Accept-Encoding': 'gzip, deflate, br'
  };

  const url = `${BASE_URL}?period=${period}&order=${order}&limit=${PAGE_SIZE}&page=${page}`;

  for (let attempt = 0; ; attempt++) {
    let response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (err) {
      // Network errors and timeouts are transient; retry them like 5xx/429.
      if (attempt >= MAX_RETRIES) throw err;
      console.warn(`Request failed (period=${period}): ${err.message}; retrying`);
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
      continue;
    }

    if (response.ok) {
      let data;
      try {
        data = JSON.parse(await response.text());
      } catch (err) {
        if (attempt >= MAX_RETRIES) throw err;
        console.warn(`Response read/parse failed (period=${period}): ${err.message}; retrying`);
        await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
        continue;
      }
      return data.directory_items;
    }

    const retryable = response.status === 429 || response.status >= 500;
    if (!retryable || attempt >= MAX_RETRIES) {
      const body = await response.text();
      throw new Error(`Discourse API error (period=${period}): ${response.status} - ${body.slice(0, 200)}`);
    }

    console.warn(`Discourse API returned ${response.status} (period=${period}); retrying`);
    await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt);
  }
}

function computeScore(item) {
  return (item.post_count || 0) +
    ((item.likes_received || 0) * 2) +
    ((item.solutions || 0) * 3);
}

function isListedUser(item) {
  return Boolean(item && item.user && item.user.username && !item.user.username.startsWith('anon'));
}

// Collect enough users to rank the top LEADERBOARD_SIZE by score. Each
// ordering is sorted descending, so a user not fetched yet has every stat at
// or below the last value fetched for that ordering. Stop once the
// LEADERBOARD_SIZE-th best score beats the best score such a user could have,
// or once such a user could only score 0 (zero-score users are not listed).
async function fetchCandidates(period, size = LEADERBOARD_SIZE) {
  const byUser = new Map();
  const floor = {};
  const exhausted = {};
  let unseenMax = 0;

  for (let page = 0; page < MAX_PAGES; page++) {
    const pending = ORDERS.filter(order => !exhausted[order]);
    const results = await Promise.all(pending.map(order => fetchUsers(period, order, page)));

    pending.forEach((order, i) => {
      const items = results[i] || [];
      if (items.length === 0) {
        exhausted[order] = true;
        floor[order] = 0;
        return;
      }
      for (const item of items) {
        if (isListedUser(item) && !byUser.has(item.user.username)) {
          byUser.set(item.user.username, item);
        }
      }
      floor[order] = items[items.length - 1][order] || 0;
    });

    if (ORDERS.every(order => exhausted[order])) return [...byUser.values()];

    unseenMax = computeScore(floor);
    if (unseenMax === 0) return [...byUser.values()];
    const scores = [...byUser.values()].map(computeScore).sort((a, b) => b - a);
    if (scores.length >= size && scores[size - 1] > unseenMax) return [...byUser.values()];
  }

  // Publishing a capped scan still beats failing, which would keep the
  // previous board, but say so in the workflow log.
  console.warn(
    `Leaderboard for period=${period} may be incomplete: stopped after ${MAX_PAGES} pages ` +
    `per ordering while unfetched users could still score up to ${unseenMax}`
  );
  return [...byUser.values()];
}

function buildLeaderboard(items) {
  if (!items) return [];

  const leaderboard = [];
  for (const item of items) {
    if (!isListedUser(item) || computeScore(item) === 0) {
      continue;
    }
    leaderboard.push({
      rank: 0,
      username: item.user.username,
      avatar: item.user.avatar_template ? `https://discuss.meshery.io${item.user.avatar_template.replace('{size}', '200')}` : '',
      profile_url: `https://discuss.meshery.io/u/${item.user.username}`,
      posts: item.post_count || 0,
      likes: item.likes_received || 0,
      solutions: item.solutions || 0,
      score: computeScore(item)
    });
  }

  leaderboard.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.username.localeCompare(b.username);
  });

  leaderboard.length = Math.min(leaderboard.length, LEADERBOARD_SIZE);
  for (let i = 0; i < leaderboard.length; i++) {
    leaderboard[i].rank = i + 1;
  }

  return leaderboard;
}

async function buildAllPeriods() {
  const entries = await Promise.all(
    PERIODS.map(async (period) => {
      const items = await fetchCandidates(period).catch((err) => {
        throw new Error(`leaderboard fetch failed for period=${period}: ${err.message}`);
      });
      return [period, buildLeaderboard(items)];
    })
  );

  const periods = Object.fromEntries(entries);

  if (!periods.all || !periods.all.length) {
    throw new Error('all-time period empty — refusing to overwrite');
  }

  return periods;
}

async function saveJSON(periods) {
  const output = {
    last_updated: new Date().toISOString(),
    default_period: 'weekly',
    periods
  };

  const outputPath = path.join(__dirname, '../../_data/leaderboard.json');
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, JSON.stringify(output, null, 2));

  for (const [period, users] of Object.entries(periods)) {
    console.log(`Saved ${users.length} users for period=${period}`);
  }
}

async function main() {
  const start = performance.now();
  try {
    const periods = await buildAllPeriods();
    await saveJSON(periods);
    console.log(`Leaderboard build completed in ${(performance.now() - start).toFixed(0)}ms`);
  } catch (err) {
    console.error(`Leaderboard build failed after ${(performance.now() - start).toFixed(0)}ms:`, err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  main();
}

module.exports = { fetchUsers, fetchCandidates, buildLeaderboard };
