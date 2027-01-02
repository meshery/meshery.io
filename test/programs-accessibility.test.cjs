'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { Liquid } = require('liquidjs');

const repoRoot = path.join(__dirname, '..');
const engine = new Liquid();

function readRepoFile(...segments) {
  return fs.readFileSync(path.join(repoRoot, ...segments), 'utf8');
}

function stripNonMarkup(source) {
  return source
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
}

const gsocLayout = readRepoFile('_layouts', 'gsoc.html');
const lfxLayout = readRepoFile('_layouts', 'lfx.html');
const programsLayout = readRepoFile('_layouts', 'programs.html');
const programListsInclude = readRepoFile('_includes', 'program-lists.html');
const programsScss = readRepoFile('_sass', 'programs.scss');
const programCss = readRepoFile('css', 'program.css');
const mlhPage = readRepoFile('collections', '_programs', 'mlh.html');
const cncfPage = readRepoFile('collections', '_programs', 'meshery_cncf.html');
const gsodPage = readRepoFile('collections', '_programs', 'gsod_2020.html');

test('Program templates and cards never nest <input> or <button> elements inside <a> links', () => {
  const files = [
    ['_layouts/gsoc.html', gsocLayout],
    ['_layouts/lfx.html', lfxLayout],
    ['_includes/program-lists.html', programListsInclude],
    ['collections/_programs/mlh.html', mlhPage],
    ['collections/_programs/meshery_cncf.html', cncfPage],
    ['collections/_programs/gsod_2020.html', gsodPage],
  ];

  for (const [name, raw] of files) {
    const clean = stripNonMarkup(raw);
    const anchors = [...clean.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)];
    assert.ok(anchors.length > 0, `Expected at least one anchor in ${name}`);

    for (const match of anchors) {
      assert.doesNotMatch(
        match[1],
        /<(?:button|input)\b/i,
        `Nested interactive element inside anchor in ${name}: ${match[0].slice(0, 80)}`
      );
    }
  }
});

test('All program Join Slack CTAs are rendered as direct semantic .participate-button links', () => {
  const ctaPages = [
    ['_layouts/gsoc.html', gsocLayout],
    ['_layouts/lfx.html', lfxLayout],
    ['collections/_programs/mlh.html', mlhPage],
    ['collections/_programs/meshery_cncf.html', cncfPage],
    ['collections/_programs/gsod_2020.html', gsodPage],
  ];

  for (const [name, raw] of ctaPages) {
    const ctaMatch = raw.match(
      /<a\b([^>]*\bclass\s*=\s*["'][^"']*\bparticipate-button\b[^"']*["'][^>]*)>\s*Join Slack\s*<\/a>/i
    );
    assert.ok(ctaMatch, `Missing semantic Join Slack .participate-button link in ${name}`);
    assert.match(ctaMatch[1], /\bhref\s*=\s*["']https:\/\/slack\.meshery\.io["']/i);
  }

  assert.match(
    cncfPage,
    /<a\b[^>]*\bid\s*=\s*["']cncf-participate-btn["'][^>]*\bclass\s*=\s*["'][^"']*\bparticipate-button\b/i
  );
});

test('GSoC project descriptions wrap markdownify output in <div class="program-p"> instead of <p>', () => {
  assert.doesNotMatch(gsocLayout, /<p\b[^>]*\bclass\s*=\s*["'][^"']*\bprogram-p\b/i);
  assert.match(
    gsocLayout,
    /<div\b[^>]*\bclass\s*=\s*["'][^"']*\bprogram-p\b[^"']*["'][^>]*>\s*\{\{\s*project\.description\s*\|\s*markdownify\s*\}\}\s*<\/div>/
  );
});

test('Programs index and GSoC headings skip empty subtitles and program cards use h3 with white bold typography', () => {
  const programsTemplate = programsLayout.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
  const gsocHeadingMatch = gsocLayout.match(/<div class="program-heading">[\s\S]*?<\/div>/);
  assert.ok(gsocHeadingMatch, 'Missing .program-heading container in _layouts/gsoc.html');

  for (const [name, template] of [
    ['_layouts/programs.html', programsTemplate],
    ['_layouts/gsoc.html', gsocHeadingMatch[0]],
  ]) {
    for (const emptySubtitle of [undefined, '', '   ']) {
      const page = { title: 'Programs' };
      if (emptySubtitle !== undefined) page.subtitle = emptySubtitle;
      const rendered = engine.parseAndRenderSync(template, { page, content: '' });
      assert.doesNotMatch(
        rendered,
        /<h2\b/i,
        `${name} rendered an <h2> for empty subtitle ${JSON.stringify(emptySubtitle)}`
      );
    }

    const populated = engine.parseAndRenderSync(template, {
      page: { title: 'Programs', subtitle: 'Open Source Internships' },
      content: '',
    });
    assert.match(populated, /<h1>Programs<\/h1>/);
    assert.match(populated, /<h2\b[^>]*>Open Source Internships<\/h2>/);
  }

  const cardMarkup = stripNonMarkup(programListsInclude);
  assert.doesNotMatch(cardMarkup, /<h1\b/i);
  assert.match(
    cardMarkup,
    /<div\b[^>]*\bclass\s*=\s*["']info["'][^>]*>\s*<h3>\s*\{\{\s*program\.name\s*\}\}\s*<\/h3>/
  );

  const infoH3RuleRe = /\.card\s+\.info\s+h3\s*\{([^}]*)\}/;
  const infoH3Match = programListsInclude.match(infoH3RuleRe);
  assert.ok(infoH3Match, 'Missing .card .info h3 rule in _includes/program-lists.html');
  assert.match(infoH3Match[1], /(?:^|[;\s])font-weight:\s*700;/m);
  assert.match(infoH3Match[1], /(?:^|[;\s])text-align:\s*center;/m);
  assert.match(infoH3Match[1], /(?:^|[;\s])color:\s*var\(--color-white\);/m);

  const cardRuleMatch = programsScss.match(/\.card-div\s*\{[^}]*?\.card\s*\{([^{}]*?)\bh3\s*\{([^}]*)\}/);
  assert.ok(cardRuleMatch, 'Missing nested .card h3 rule in _sass/programs.scss');
  assert.doesNotMatch(programsScss, /\.card-div\s*\{[^}]*?\.card\s*\{[^{}]*?\bh1\b/);
  assert.match(cardRuleMatch[2], /(?:^|[;\s])font-weight:\s*700;/m);
  assert.match(cardRuleMatch[2], /(?:^|[;\s])text-align:\s*center;/m);
  assert.match(cardRuleMatch[2], /(?:^|[;\s])color:\s*var\(--color-white\);/m);
});

test('Program stylesheet prevents green-on-green hover text and provides focus-visible outline on .participate-button', () => {
  assert.match(
    programCss,
    /(?:^|})\s*\.participate-button\s*\{[^}]*?(?:^|[;\s])text-decoration:\s*none;/m
  );
  assert.match(
    programCss,
    /\.participate-button:hover(?=\s*(?:,|\{))[^{]*\{[^}]*?(?:^|[;\s])color:\s*#fff;/m
  );
  assert.match(
    programCss,
    /\.participate-button:hover(?=\s*(?:,|\{))[^{]*\{[^}]*?(?:^|[;\s])text-decoration:\s*none;/m
  );
  assert.match(
    programCss,
    /(?:^|})\s*\.participate-button:focus-visible\s*\{[^}]*?(?:^|[;\s])outline:\s*(?!none\b|0(?:[a-z%]|\s|;|$))[^;]+;/m
  );
  assert.doesNotMatch(
    programCss,
    /\.participate-button:focus-visible\s*\{[^}]*?(?:^|[;\s])outline:\s*(?:none\b|0(?:[a-z%]|\s|;|$))/m
  );
});
