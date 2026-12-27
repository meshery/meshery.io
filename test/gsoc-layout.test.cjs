'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const yaml = require('js-yaml');
const { Liquid } = require('liquidjs');

const root = path.join(__dirname, '..');
const programsDir = path.join(root, 'collections', '_programs', 'gsoc');
const layout = fs.readFileSync(path.join(root, '_layouts', 'gsoc.html'), 'utf8');
const projectTemplate = layout.match(/{% for project in page\.projects %}[\s\S]*?<\/ul>\s*<\/div>\s*{% endfor %}/)[0];

const engine = new Liquid();
// Stands in for kramdown: just enough Markdown to show that the filter is used.
engine.registerFilter('markdownify', (text) => {
  const html = String(text ?? '')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  return `<p>${html}</p>\n`;
});

const render = (project) => engine.parseAndRenderSync(projectTemplate, { page: { projects: [project] } });

test('outcomes render Markdown links and code without a paragraph wrapper', () => {
  const html = render({ outcomes: ['Use [BATS](https://example.com) with `mesheryctl`.'] });

  assert.match(html, /<li>Use <a href="https:\/\/example\.com">BATS<\/a> with <code>mesheryctl<\/code>\.<\/li>/);
});

test('a project without outcomes has no empty outcomes section', () => {
  assert.doesNotMatch(render({ title: 'Project' }), /Expected outcomes/);
});

test('skills given as a list render one item per skill', () => {
  const html = render({ skills: ['Golang.', 'Graph libraries like `gonum`.'] });

  assert.match(html, /<li>Golang\.<\/li>\s*<li>Graph libraries like <code>gonum<\/code>\.<\/li>/);
});

test('skills given as text stay on one line', () => {
  assert.match(render({ skills: 'Golang, Kubernetes' }), /<li><b>Recommended Skills:<\/b> Golang, Kubernetes<\/li>/);
});

test('every outcome and skill is text, not a mapping from an unquoted colon', () => {
  for (const file of fs.readdirSync(programsDir)) {
    const [, frontMatter] = fs.readFileSync(path.join(programsDir, file), 'utf8').match(/^---\r?\n([\s\S]*?)\r?\n---/);
    for (const project of yaml.load(frontMatter).projects ?? []) {
      for (const item of [project.outcomes ?? [], project.skills ?? []].flat()) {
        assert.equal(typeof item, 'string', `${file}: ${project.title}: ${JSON.stringify(item)}`);
      }
    }
  }
});
