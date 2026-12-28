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
engine.registerFilter('markdownify', (text) => {
  const html = String(text ?? '')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return `<p>${html}</p>\n`;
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

test('no LFX page shows backticks around code', () => {
  for (const file of fs.readdirSync(programsDir)) {
    const [, frontMatter] = fs.readFileSync(path.join(programsDir, file), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
    for (const term of yaml.load(frontMatter).terms ?? []) {
      for (const project of term.projects ?? []) {
        assert.doesNotMatch(render(project), /`/, `${file}: ${project.title}`);
      }
    }
  }
});
