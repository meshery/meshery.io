'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { Liquid } = require('liquidjs');

const root = path.join(__dirname, '..');
const programsDir = path.join(root, 'collections', '_programs', 'lfx');
const layout = fs.readFileSync(path.join(root, '_layouts', 'lfx.html'), 'utf8');
const projectTemplate = layout.match(/{% for project in term\.projects %}[\s\S]*?<\/div>\s*{% endfor %}/)[0];

const engine = new Liquid();
// Stands in for kramdown: just enough Markdown to show that the filter is used.
// Like kramdown, it makes a list of a leading "1. " unless the dot is escaped, and a dash of "--".
engine.registerFilter('markdownify', (text) => {
  const html = String(text ?? '')
    .split(/(`[^`]+`)/)
    .map((part, i) => (i % 2 ? `<code>${part.slice(1, -1)}</code>` : part.replace(/--/g, '\u2013')))
    .join('')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  const numbered = html.match(/^\d+\.\s+([\s\S]*)$/);
  return numbered ? `<ol>\n  <li>${numbered[1]}</li>\n</ol>\n` : `<p>${html.replace(/\\\./g, '.')}</p>\n`;
});

const render = (project) => engine.parseAndRenderSync(projectTemplate, { term: { projects: [project] } });

for (const field of ['skills_list', 'responsibilities', 'outcomes']) {
  test(`${field} render Markdown links and code without a paragraph wrapper`, () => {
    const html = render({ [field]: ['Golang.', 'Use [BATS](https://example.com) with `mesheryctl`.'] });

    assert.match(html, /<li>Golang\.<\/li>/);
    assert.match(html, /<li>Use <a href="https:\/\/example\.com">BATS<\/a> with <code>mesheryctl<\/code>\.<\/li>/);
  });
}

test('skills given as text stay in one paragraph', () => {
  assert.match(render({ skills: 'Golang, Kubernetes' }), /<p class="program-p">Golang, Kubernetes<\/p>/);
});

const projectsIn = (file) => {
  const [, frontMatter] = fs.readFileSync(path.join(programsDir, file), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return (yaml.load(frontMatter).terms ?? []).flatMap((term) => term.projects ?? []);
};

test('no LFX page shows backticks around code', () => {
  for (const file of fs.readdirSync(programsDir)) {
    for (const project of projectsIn(file)) {
      assert.doesNotMatch(render(project), /`/, `${file}: ${project.title}`);
    }
  }
});

test('the numbered outcomes on the 2023 page keep their numbers', () => {
  const project = projectsIn('lfx_2023.md').find(({ title }) => title === 'CNCF TAG Network: Meshery MeshModels');
  const items = [...render({ outcomes: project.outcomes }).matchAll(/<li>(.*)<\/li>/g)].map(([, item]) => item);

  assert.deepEqual(items.map((item) => item.slice(0, 3)), ['1. ', '2. ', '3. ', '4. ']);
});

test('no list item on an LFX page turns into a numbered list or loses the dashes of a flag', () => {
  for (const file of fs.readdirSync(programsDir)) {
    for (const { title, skills_list, responsibilities, outcomes } of projectsIn(file)) {
      const html = render({ skills_list, responsibilities, outcomes });
      assert.doesNotMatch(html, /<ol>/, `${file}: ${title}`);
      assert.doesNotMatch(html, /\s\u2013\w/, `${file}: ${title}`);
    }
  }
});
