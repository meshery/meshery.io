'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const yaml = require('js-yaml');
const { Liquid } = require('liquidjs');

const root = path.join(__dirname, '..');
const workflow = yaml.load(
  fs.readFileSync(path.join(root, '.github/workflows/discussions-data-files-update.yml'), 'utf8')
);
const fetchStep = workflow.jobs.update.steps.find((step) => /\bcurl\b/.test(step.run || '')).run;
const template = fs.readFileSync(path.join(root, '_includes/popular-discuss-posts.html'), 'utf8');

const liquid = new Liquid({ strictFilters: true, jekyllInclude: true });
liquid.registerFilter('uri_escape', encodeURI);

const COMMITTED = '{"committed": true}';
const skip = spawnSync('jq', ['--version']).error ? 'jq is not installed' : false;

// 40 topics, the latest first. The older a topic is, the more views it has, so
// the most viewed ones are not among the latest 30.
const users = [
  { id: 1, username: 'ada', name: 'Ada Lovelace' },
  { id: 2, username: 'grace', name: '' },
  { id: 3, username: 'linus', name: null },
];
const forum = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  title: `Topic ${i + 1}`,
  slug: `topic-${i + 1}`,
  views: (i + 1) * 10,
  created_at: '2026-01-01T00:00:00.000Z',
  posters: [{ user_id: users[i % 3].id }],
}));

// Stands in for curl. Answers as Discourse does: one page of 30 topics, the
// latest ones unless the URL asks for another order. TEST_BODY replaces the answer.
const curlStub = `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const url = new URL(args.find((arg) => arg.startsWith('https://')));
const { users, forum } = JSON.parse(process.env.TEST_FORUM);
if (url.searchParams.get('order') === 'views') forum.sort((a, b) => b.views - a.views);
const body = JSON.stringify({ users, topic_list: { topics: forum.slice(0, 30) } });
fs.writeFileSync(args[args.indexOf('-o') + 1], process.env.TEST_BODY || body);
`;

// Runs the fetch step of the workflow the way GitHub does, in an empty folder.
function runFetchStep(body = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-discuss-'));
  try {
    const [bin, temp, data] = ['bin', 'temp', '_data/discuss'].map((name) => {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      return path.join(dir, name);
    });
    fs.writeFileSync(path.join(bin, 'curl'), curlStub, { mode: 0o755 });
    fs.writeFileSync(path.join(data, 'meshery.json'), COMMITTED);
    const result = spawnSync('bash', ['-e', '-c', fetchStep], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        RUNNER_TEMP: temp,
        TEST_FORUM: JSON.stringify({ users, forum }),
        TEST_BODY: body,
      },
    });
    return {
      status: result.status,
      stderr: result.stderr,
      data: fs.readFileSync(path.join(data, 'meshery.json'), 'utf8'),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function renderSection(data) {
  const html = liquid.parseAndRenderSync(template, {
    include: { tag: 'meshery' },
    site: { data: { discuss: { meshery: data } } },
  });
  return html
    .split('<li class="post">')
    .slice(1)
    .map((item) => ({
      title: item.match(/rel="noopener noreferrer">\s*([^<]+?)\s*<\/a>/)[1],
      author: item.match(/class="post-author"[^>]*>\s*([^<]*?)\s*<\/span>/)[1],
    }));
}

test('the section lists the 10 most viewed topics of the whole tag', { skip }, () => {
  const { status, stderr, data } = runFetchStep();
  assert.equal(status, 0, stderr);
  assert.deepEqual(
    renderSection(JSON.parse(data)).map((post) => post.title),
    [40, 39, 38, 37, 36, 35, 34, 33, 32, 31].map((n) => `Topic ${n}`)
  );
});

test('the committed data stays when the answer is not usable', { skip }, async (t) => {
  const answers = {
    'topics that are not sorted by views': JSON.stringify({ users, topic_list: { topics: forum } }),
    'an empty topic list': '{"topic_list": {"topics": []}}',
    'an HTML error page': '<!DOCTYPE html><title>502</title>',
  };
  for (const [name, body] of Object.entries(answers)) {
    await t.test(name, () => {
      const { status, data } = runFetchStep(body);
      assert.notEqual(status, 0);
      assert.equal(data, COMMITTED);
    });
  }
});

test('topics with the same number of views are accepted', { skip }, () => {
  const topics = [7, 7, 5].map((views, i) => ({ ...forum[i], views }));
  const body = JSON.stringify({ users, topic_list: { topics } });
  const { status, stderr, data } = runFetchStep(body);
  assert.equal(status, 0, stderr);
  assert.equal(data, body);
});

test('the username is shown for an author without a display name', () => {
  const authors = renderSection({ users, topic_list: { topics: forum.slice(0, 3) } })
    .map((post) => post.author)
    .sort();
  assert.deepEqual(authors, ['Ada Lovelace', 'grace', 'linus']);
});
