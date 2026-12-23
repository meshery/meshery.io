'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const includesDir = path.join(root, '_includes');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

function createLiquid() {
  const engine = new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });
  engine.registerFilter('relative_url', (val) => String(val || ''));
  engine.registerFilter('uri_escape', (val) => encodeURIComponent(String(val || '')));
  return engine;
}

const liquid = createLiquid();

function buildRubyEnv() {
  const bundleBase = path.join(root, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  return { ...process.env, GEM_PATH: gemPath };
}

const rubyEnv = buildRubyEnv();
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
const hasJekyll =
  hasRuby &&
  spawnSync('ruby', ['-e', 'require "jekyll"; require "json"'], {
    cwd: root,
    env: rubyEnv,
    encoding: 'utf8',
  }).status === 0;

function makeElement(opts = {}) {
  const attrs = { ...(opts.attrs || {}) };
  const classes = new Set((opts.className || '').split(/\s+/).filter(Boolean));
  const listeners = {};
  const el = {
    style: { ...(opts.style || {}) },
    _doc: opts.doc || null,
    classList: {
      toggle: (name, force) => {
        if (force === undefined) {
          if (classes.has(name)) {
            classes.delete(name);
            return false;
          }
          classes.add(name);
          return true;
        }
        if (force) classes.add(name);
        else classes.delete(name);
        return Boolean(force);
      },
      contains: (name) => classes.has(name),
    },
    getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
    setAttribute: (name, val) => { attrs[name] = String(val); },
    addEventListener: (type, fn) => {
      listeners[type] = listeners[type] || [];
      listeners[type].push(fn);
    },
    dispatch: (type, event = {}) => {
      (listeners[type] || []).forEach((fn) => fn(event));
    },
    focus: () => {
      if (el._doc) el._doc.activeElement = el;
    },
    contains: opts.contains || (() => false),
    querySelectorAll: opts.querySelectorAll || (() => []),
    getElementsByClassName: opts.getElementsByClassName || (() => []),
  };
  return el;
}

test('features.html removes global leaks, duplicate IDs, and invalid HTML nesting', () => {
  const raw = read('_includes', 'features.html');
  assert.doesNotMatch(raw, /window\.onload\s*=/);
  assert.doesNotMatch(raw, /function\s+openTab\b/);
  assert.doesNotMatch(raw, /onclick=/);
  assert.doesNotMatch(raw, /id="logo-dark-light"/);
  assert.match(raw, /class="logo-dark-light"/);
  assert.doesNotMatch(raw, /<p>(?:(?!<\/p>)[\s\S])*?<div class="button-para">/);
  assert.doesNotMatch(raw, /<span>\s*<!--[\s\S]*?-->\s*<\/div>/);
  assert.match(raw, /role="tablist"[^>]*aria-label="Relationship types"/);
  assert.match(raw, /role="tab"[^>]*aria-selected="true"[^>]*data-relationship="edge"/);
  assert.match(raw, /id="carousel"[^>]*role="tabpanel"/);
});

test('features.html script preserves window.onload, supports keyboard tabs, pauses on focus, and honors reduced motion', () => {
  const raw = read('_includes', 'features.html');
  const scriptMatch = raw.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch);

  function setup(reducedMotion) {
    const timers = [];
    const cleared = [];
    const doc = { readyState: 'complete', activeElement: null };

    const edge1 = makeElement({ className: 'tabcontent edge', doc });
    const edge2 = makeElement({ className: 'tabcontent edge', doc });
    const hier1 = makeElement({ className: 'tabcontent hierarchical', doc });
    const sib1 = makeElement({ className: 'tabcontent sibling', doc });
    const allSlides = [edge1, edge2, hier1, sib1];

    const tabEdge = makeElement({
      className: 'tablinks active',
      doc,
      attrs: { role: 'tab', 'aria-selected': 'true', tabindex: '0', 'data-relationship': 'edge' },
    });
    const tabHier = makeElement({
      className: 'tablinks',
      doc,
      attrs: { role: 'tab', 'aria-selected': 'false', tabindex: '-1', 'data-relationship': 'hierarchical' },
    });
    const tabSib = makeElement({
      className: 'tablinks',
      doc,
      attrs: { role: 'tab', 'aria-selected': 'false', tabindex: '-1', 'data-relationship': 'sibling' },
    });
    const tabs = [tabEdge, tabHier, tabSib];

    const carousel = makeElement({
      doc,
      getElementsByClassName: (cls) => {
        if (cls === 'tabcontent') return allSlides;
        if (cls === 'edge') return [edge1, edge2];
        if (cls === 'hierarchical') return [hier1];
        if (cls === 'sibling') return [sib1];
        return [];
      },
    });
    const section = makeElement({
      doc,
      querySelectorAll: (sel) => (sel === '[role="tab"]' ? tabs : []),
      contains: (node) => tabs.includes(node),
    });

    doc.getElementById = (id) => ({ relationships: section, carousel }[id] || null);
    const existingOnload = () => 'kept';
    const win = {
      onload: existingOnload,
      matchMedia: () => ({ matches: reducedMotion }),
    };

    vm.runInNewContext(scriptMatch[1], {
      document: doc,
      window: win,
      setTimeout: (fn) => {
        const id = timers.length + 1;
        timers.push({ id, fn });
        return id;
      },
      clearTimeout: (id) => cleared.push(id),
    });

    return { doc, win, existingOnload, section, carousel, tabs, edge1, edge2, hier1, timers, cleared };
  }

  const normal = setup(false);
  assert.equal(normal.win.onload, normal.existingOnload);
  assert.equal(normal.edge1.style.display, 'block');
  assert.equal(normal.edge2.style.display, 'none');
  assert.equal(normal.timers.length, 1);

  // Focus inside pauses rotation; focus leaving resumes
  normal.section.dispatch('focusin');
  assert.equal(normal.cleared.length, 1);
  normal.section.dispatch('focusout', { relatedTarget: null });
  assert.equal(normal.timers.length, 2);

  // ArrowRight switches tab and moves focus
  let prevented = false;
  normal.tabs[0].dispatch('keydown', { key: 'ArrowRight', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(normal.tabs[1].getAttribute('aria-selected'), 'true');
  assert.equal(normal.tabs[0].getAttribute('aria-selected'), 'false');
  assert.equal(normal.hier1.style.display, 'block');
  assert.equal(normal.doc.activeElement, normal.tabs[1]);

  // Reduced motion disables auto-rotation timer
  const reduced = setup(true);
  assert.equal(reduced.timers.length, 0);

  // Missing elements do not throw
  vm.runInNewContext(scriptMatch[1], {
    document: { readyState: 'complete', getElementById: () => null },
    window: {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
});

test('meshery-catalog and card escape metadata, fix technology slugs, encode CDN URLs, and block unsafe links', () => {
  const tpl = read('_includes', 'meshery-catalog.html');
  const html = liquid.parseAndRenderSync(tpl, {
    site: {
      baseurl: '',
      catalog: [
        {
          name: 'Bad "Name" <img src=x>',
          type: 'deployment" onmouseover="alert(1)',
          Status: 'Published',
          patternId: 'meshery-id-123/evil?x=1',
          permalink: 'javascript:alert(1)',
          compatibility: ['AWS Lambda', 'AWS Lambda', 'Istio'],
        },
        {
          name: 'Safe Pattern',
          type: 'security',
          Status: 'Published',
          patternId: 'abc-def-456',
          permalink: '/catalog/security/safe-pattern',
          compatibility: ['Kubernetes'],
        },
      ],
    },
  });

  // Technology slug fix (no "aws -lambda") and no broken duplicate-item commas
  assert.match(html, /technology='\["aws-lambda","aws-lambda","istio"\]'/);
  assert.doesNotMatch(html, /aws -lambda/);

  // Malicious link omitted, text escaped, CDN URL encoded, no patId IDs, safe onerror
  assert.doesNotMatch(html, /javascript:alert\(1\)/);
  assert.doesNotMatch(html, /<img src=x>/);
  assert.doesNotMatch(html, /id="patId/);
  assert.match(html, /href="\/catalog\/security\/safe-pattern"/);
  assert.match(html, /meshery-id-123%2Fevil%3Fx%3D1-light\.png/);
  assert.match(html, /onerror="this\.onerror=null;/);
  assert.match(html, /data-pattern-id="abc-def-456"/);
});

test('card.html rendering matches Jekyll 4.4.1', { skip: !hasJekyll }, () => {
  const tpl = read('_includes', 'card.html');
  const rubyProgram = `
    require "json"
    require "jekyll"

    payload = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => payload["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("card.html").parse(payload["tpl"])
    out = parsed.render!(
      { "site" => { "baseurl" => "" }, "pattern" => payload["pattern"] },
      :registers => { :site => site },
      :strict_filters => true
    )
    print out
  `;
  const res = spawnSync('ruby', ['-e', rubyProgram], {
    cwd: root,
    env: rubyEnv,
    input: JSON.stringify({
      root,
      tpl,
      pattern: {
        name: '<b>Safe</b>',
        type: 'deployment',
        patternId: 'id-1-23',
        permalink: '/catalog/deployment/safe',
      },
    }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /&lt;b&gt;Safe&lt;\/b&gt;/);
  assert.match(res.stdout, /href="\/catalog\/deployment\/safe"/);
  assert.match(res.stdout, /onerror="this\.onerror=null;/);
});
