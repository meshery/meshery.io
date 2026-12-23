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
  return new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });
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
    id: opts.id || '',
    hidden: Boolean(opts.hidden),
    style: { ...(opts.style || {}) },
    _doc: opts.doc || null,
    _panel: opts.panel || null,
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
    closest: (sel) => (sel === '[role="tabpanel"]' ? el._panel : null),
    querySelector: opts.querySelector || (() => null),
    querySelectorAll: opts.querySelectorAll || (() => []),
  };
  return el;
}

test('catalog-help-modal fixes duplicate IDs, scrollbar leak, stray tags, ARIA, and rel attributes', () => {
  const tpl = read('_includes', 'catalog-help-modal.html');
  const html = liquid.parseAndRenderSync(tpl, { site: { baseurl: '' } });

  assert.doesNotMatch(html, /(?:^|\s)::-webkit-scrollbar\s*\{/m);
  assert.match(html, /\.help-modal::-webkit-scrollbar\s*\{/);
  assert.doesNotMatch(html, /function\s+openTab\b/);
  assert.doesNotMatch(html, /onclick=/);
  assert.doesNotMatch(html, /<\/a>\s*<\/div>\s*<div id="MesheryCLI"/);

  assert.equal((html.match(/id="start-pattern-design"/g) || []).length, 1);
  assert.equal((html.match(/id="start-pattern-filter"/g) || []).length, 1);
  assert.doesNotMatch(html, /id="start-pattern"/);
  assert.match(html, /data-clipboard-target="#start-pattern-design"/);
  assert.match(html, /data-clipboard-target="#start-pattern-filter"/);

  assert.match(html, /id="myModal"[^>]*role="dialog"[^>]*aria-modal="true"[^>]*aria-labelledby="help-modal-title"[^>]*aria-hidden="true"[^>]*hidden/);
  assert.match(html, /<button type="button" class="closed" aria-label="Close help dialog">/);
  assert.match(html, /role="tablist"/);
  assert.match(html, /role="tab"[^>]*aria-selected="true"[^>]*aria-controls="MesheryUI"/);
  assert.match(html, /role="tab"[^>]*aria-selected="false"[^>]*aria-controls="MesheryCLI"/);
  assert.match(html, /role="tabpanel"[^>]*aria-labelledby="help-tab-ui"/);
  assert.match(html, /role="tabpanel"[^>]*aria-labelledby="help-tab-cli"[^>]*hidden/);

  const targetBlankLinks = html.match(/<a\b[^>]*target="_blank"[^>]*>/g) || [];
  assert.equal(targetBlankLinks.length, 2);
  for (const tag of targetBlankLinks) {
    assert.match(tag, /rel="noopener noreferrer"/);
  }
});

test('help-modal.js handles dialog open/close, tabs, Escape, focus trap, video pause, and preserves window.onclick', () => {
  const code = read('assets', 'js', 'help-modal.js');
  const docListeners = {};
  const doc = {
    body: { style: { overflow: 'auto' } },
    activeElement: null,
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    dispatch: (type, event = {}) => {
      (docListeners[type] || []).forEach((fn) => fn(event));
    },
  };

  const trigger = makeElement({ id: 'myBtn', doc });
  const closeBtn = makeElement({ className: 'closed', doc });
  const panelUi = makeElement({ id: 'MesheryUI', doc });
  const panelCli = makeElement({ id: 'MesheryCLI', doc, hidden: true, style: { display: 'none' } });
  const tabUi = makeElement({
    id: 'help-tab-ui',
    doc,
    className: 'tablinks active',
    attrs: { role: 'tab', 'aria-selected': 'true', 'aria-controls': 'MesheryUI', tabindex: '0' },
  });
  const tabCli = makeElement({
    id: 'help-tab-cli',
    doc,
    className: 'tablinks',
    attrs: { role: 'tab', 'aria-selected': 'false', 'aria-controls': 'MesheryCLI', tabindex: '-1' },
  });
  const cliLink = makeElement({ doc, panel: panelCli });
  const video = {
    paused: false,
    pause() { this.paused = true; },
  };
  const modal = makeElement({
    id: 'myModal',
    doc,
    hidden: true,
    style: { display: 'none' },
    attrs: { 'aria-hidden': 'true' },
    querySelector: (sel) => (sel === '.closed' ? closeBtn : null),
    querySelectorAll: (sel) => {
      if (sel === '[role="tab"]') return [tabUi, tabCli];
      if (sel === '[role="tabpanel"]') return [panelUi, panelCli];
      if (sel === 'video') return [video];
      return [closeBtn, tabUi, tabCli, cliLink];
    },
  });

  doc.getElementById = (id) => ({ myModal: modal, myBtn: trigger }[id] || null);
  const existingOnClick = () => 'kept';
  const win = { onclick: existingOnClick };

  vm.runInNewContext(code, { document: doc, window: win });
  assert.equal(win.onclick, existingOnClick);

  trigger.focus();
  trigger.dispatch('click');
  assert.equal(modal.hidden, false);
  assert.equal(modal.style.display, 'flex');
  assert.equal(modal.getAttribute('aria-hidden'), 'false');
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.activeElement, closeBtn);

  // Switch tab with ArrowRight
  let prevented = false;
  tabUi.dispatch('keydown', { key: 'ArrowRight', preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(tabCli.getAttribute('aria-selected'), 'true');
  assert.equal(tabUi.getAttribute('aria-selected'), 'false');
  assert.equal(panelUi.hidden, true);
  assert.equal(panelCli.hidden, false);
  assert.equal(doc.activeElement, tabCli);

  // Tab trap wraps backward from closeBtn to cliLink
  let wrapped = false;
  closeBtn.focus();
  doc.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: () => { wrapped = true; } });
  assert.equal(wrapped, true);
  assert.equal(doc.activeElement, cliLink);

  // Escape closes, pauses video, restores overflow & focus
  doc.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
  assert.equal(video.paused, true);
  assert.equal(modal.hidden, true);
  assert.equal(modal.getAttribute('aria-hidden'), 'true');
  assert.equal(doc.body.style.overflow, 'auto');
  assert.equal(doc.activeElement, trigger);

  // Missing elements do not throw
  const emptyDoc = {
    body: { style: {} },
    getElementById: () => null,
    addEventListener: () => {},
  };
  vm.runInNewContext(code, { document: emptyDoc, window: {} });
});

test('video-modal escapes metadata, blocks unsafe video URLs, and matches Jekyll 4.4.1', { skip: !hasJekyll }, () => {
  const tpl = read('_includes', 'video-modal.html');
  const unsafeHtml = liquid.parseAndRenderSync(tpl, {
    site: { baseurl: '' },
    include: {
      title: 'Title <script>alert(1)</script>',
      content: '<img src=x onerror=alert(2)>',
      video: 'javascript:alert(3)',
      type: 'mp4" onerror="alert(4)',
    },
  });
  assert.doesNotMatch(unsafeHtml, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(unsafeHtml, /<img src=x onerror=alert\(2\)>/);
  assert.doesNotMatch(unsafeHtml, /javascript:alert\(3\)/);
  assert.doesNotMatch(unsafeHtml, /<source\b/);
  assert.match(unsafeHtml, /role="dialog"[^>]*aria-modal="true"[^>]*aria-hidden="true"[^>]*hidden/);
  assert.match(unsafeHtml, /<button type="button" class="close-video" aria-label="Close video dialog"/);

  const rubyProgram = `
    require "json"
    require "jekyll"

    payload = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => payload["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("video-modal.html").parse(payload["tpl"])
    out = parsed.render!(
      { "site" => { "baseurl" => "" }, "include" => payload["include"] },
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
      include: {
        title: 'Demo',
        content: '<b>safe text</b>',
        video: '/assets/video/demo.mp4',
        type: 'mp4',
      },
    }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /&lt;b&gt;safe text&lt;\/b&gt;/);
  assert.match(res.stdout, /<source src="\/assets\/video\/demo\.mp4" type="video\/mp4">/);
});

test('video-modal.js handles play rejection, Escape, backdrop close, and preserves window.onclick', () => {
  const code = read('assets', 'js', 'video-modal.js');
  const docListeners = {};
  const doc = {
    activeElement: null,
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    dispatch: (type, event = {}) => {
      (docListeners[type] || []).forEach((fn) => fn(event));
    },
  };
  const trigger = makeElement({ id: 'video-modal', doc });
  const closeBtn = makeElement({ className: 'close-video', doc });
  const video = {
    paused: true,
    play() { return Promise.reject(new Error('autoplay blocked')); },
    pause() { this.paused = true; },
  };
  const modal = makeElement({
    id: 'modal',
    doc,
    hidden: true,
    attrs: { 'aria-hidden': 'true' },
    querySelector: (sel) => (sel === '.close-video' ? closeBtn : null),
    querySelectorAll: () => [closeBtn],
  });
  doc.getElementById = (id) => ({ modal, 'video-modal': trigger, video }[id] || null);
  const existingOnClick = () => 'kept';
  const win = { onclick: existingOnClick };

  vm.runInNewContext(code, { document: doc, window: win });
  assert.equal(win.onclick, existingOnClick);

  trigger.focus();
  trigger.dispatch('click');
  assert.equal(modal.hidden, false);
  assert.equal(modal.getAttribute('aria-hidden'), 'false');
  assert.equal(doc.activeElement, closeBtn);

  modal.dispatch('click', { target: modal });
  assert.equal(modal.hidden, true);
  assert.equal(modal.getAttribute('aria-hidden'), 'true');
  assert.equal(doc.activeElement, trigger);

  trigger.dispatch('click');
  doc.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
  assert.equal(modal.hidden, true);
  assert.equal(doc.activeElement, trigger);
});
