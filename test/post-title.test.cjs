'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { Liquid } = require('liquidjs');

const postTitle = fs.readFileSync(path.join(__dirname, '../_includes/post-title.html'), 'utf8');

const post = {
  author: 'Lee Calcote',
  categories: ['Kubernetes'],
  date: '2020-05-21',
};

function render(page) {
  return new Liquid().parseAndRenderSync(postTitle, { site: { baseurl: '' }, include: { post }, page });
}

function authorOf(html) {
  return html.match(/<span class="post-author">([\s\S]*?)<\/span>/)[1].trim();
}

test('blog lists show the author of each post, not of the list page', () => {
  assert.equal(authorOf(render({ title: 'Blog' })), 'Lee Calcote');
});

test('a post page shows its own author', () => {
  assert.equal(authorOf(render(post)), 'Lee Calcote');
});

test('category labels are lowercase', () => {
  assert.match(render(post), /<a href="\/blog\/category\/kubernetes\/">kubernetes<\/a>/);
});
