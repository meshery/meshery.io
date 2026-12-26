"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { Liquid } = require("liquidjs");
const { test } = require("node:test");

// strictFilters makes a filter that Liquid does not have an error instead of a no-op.
const liquid = new Liquid({
  root: path.join(__dirname, "..", "_includes"),
  extname: ".html",
  strictFilters: true,
  jekyllInclude: true,
});
liquid.registerFilter("slugify", (value) =>
  String(value).toLowerCase().replace(/\s+/g, "-"),
);
liquid.registerFilter("relative_url", (url) => url);
liquid.registerFilter("image_size_attributes", () => "");

const post = (title, author) => ({
  title,
  author,
  url: "/blog/post/",
  date: "2026-01-02",
  categories: ["Open Source"],
});

const authorsIn = (html) =>
  [...html.matchAll(/<span class="post-author">([^<]*)<\/span>/g)].map(
    (match) => match[1].trim(),
  );

test("each post in a list shows its own author", () => {
  const html = liquid.parseAndRenderSync(
    "{% include list-posts.html posts=posts %}",
    {
      site: { baseurl: "" },
      page: { title: "Blog", author: "List page author" },
      posts: [post("First", "Lee Calcote"), post("Second", "Meshery Authors")],
    },
  );

  assert.deepEqual(authorsIn(html), ["Lee Calcote", "Meshery Authors"]);
});

test("a post page shows its author and lowercase category labels", () => {
  const html = liquid.parseAndRenderSync(
    "{% include post-title.html post=page %}",
    {
      site: { baseurl: "" },
      page: post("First", "Lee Calcote"),
    },
  );

  assert.deepEqual(authorsIn(html), ["Lee Calcote"]);
  assert.match(
    html,
    /<a href="\/blog\/category\/open-source\/">open source<\/a>/,
  );
});
