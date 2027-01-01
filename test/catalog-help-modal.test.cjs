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
  engine.registerFilter('relative_url', function (val) {
    const str = String(val || '');
    const site = this.context.environments.site || {};
    const base = String(site.baseurl || '').replace(/\/+$/, '');
    if (!str.startsWith('/')) return str;
    return `${base}${str}`;
  });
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
    id: opts.id || '',
    tagName: (opts.tagName || 'DIV').toUpperCase(),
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
    contains: opts.contains || (() => false),
    closest: (sel) => (sel === '[role="tabpanel"]' ? el._panel : null),
    querySelector: opts.querySelector || (() => null),
    querySelectorAll: opts.querySelectorAll || (() => []),
  };
  return el;
}

test('catalog-help-modal fixes duplicate IDs, scrollbar leak, close button specificity, stray tags, ARIA, and rel attributes', () => {
  const tpl = read('_includes', 'catalog-help-modal.html');
  const html = liquid.parseAndRenderSync(tpl, { site: { baseurl: '' } });

  assert.doesNotMatch(html, /(?:^|\s)::-webkit-scrollbar\s*\{/m);
  assert.match(html, /\.help-modal::-webkit-scrollbar\s*\{/);
  assert.doesNotMatch(html, /function\s+openTab\b/);
  assert.doesNotMatch(html, /onclick=/);
  assert.doesNotMatch(html, /<\/a>\s*<\/div>\s*<div id="MesheryCLI"/);

  // Close button selector must win over `.tab button` and `.tab button:hover`
  const hoverIdx = html.indexOf('.tab button:hover');
  const closedIdx = html.indexOf('.tab button.closed {');
  const closedHoverIdx = html.indexOf('.tab button.closed:hover,');
  assert.ok(hoverIdx !== -1 && closedIdx > hoverIdx, '.tab button.closed must appear after .tab button:hover');
  assert.ok(closedHoverIdx > closedIdx, '.tab button.closed:hover must appear after .tab button.closed');
  const closedRule = html.slice(closedIdx, html.indexOf('}', closedIdx));
  assert.match(closedRule, /float:\s*right;/);
  assert.match(closedRule, /background-color:\s*transparent;/);
  assert.match(closedRule, /padding:\s*4px 10px;/);
  const closedHoverRule = html.slice(closedHoverIdx, html.indexOf('}', closedHoverIdx));
  assert.match(closedHoverRule, /background-color:\s*transparent;/);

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

test('help-modal.js upgrades span opener, handles tabs/video forward Tab/outside focus, pauses video, and preserves window.onclick', () => {
  const code = read('assets', 'js', 'help-modal.js');
  const docListeners = {};
  const bodyEl = { style: { overflow: 'auto' }, focus() { doc.activeElement = bodyEl; } };
  const doc = {
    body: bodyEl,
    documentElement: {},
    activeElement: bodyEl,
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    dispatch: (type, event = {}) => {
      (docListeners[type] || []).forEach((fn) => fn(event));
    },
  };

  const trigger = makeElement({ id: 'myBtn', tagName: 'SPAN', doc });
  const closeBtn = makeElement({ className: 'closed', tagName: 'BUTTON', doc });
  const panelUi = makeElement({ id: 'MesheryUI', doc });
  const panelCli = makeElement({ id: 'MesheryCLI', doc, hidden: true, style: { display: 'none' } });
  const tabUi = makeElement({
    id: 'help-tab-ui',
    tagName: 'BUTTON',
    doc,
    className: 'tablinks active',
    attrs: { role: 'tab', 'aria-selected': 'true', 'aria-controls': 'MesheryUI', tabindex: '0' },
  });
  const tabCli = makeElement({
    id: 'help-tab-cli',
    tagName: 'BUTTON',
    doc,
    className: 'tablinks',
    attrs: { role: 'tab', 'aria-selected': 'false', 'aria-controls': 'MesheryCLI', tabindex: '-1' },
  });
  const cliLink = makeElement({ tagName: 'A', doc, panel: panelCli });
  const videoEl = makeElement({ tagName: 'VIDEO', doc, panel: panelUi });
  videoEl.paused = false;
  videoEl.pause = function () { this.paused = true; };

  const insideSet = new Set([closeBtn, tabUi, tabCli, cliLink, videoEl]);
  const modal = makeElement({
    id: 'myModal',
    doc,
    hidden: true,
    style: { display: 'none' },
    attrs: { 'aria-hidden': 'true' },
    contains: (el) => insideSet.has(el),
    querySelector: (sel) => (sel === '.closed' ? closeBtn : null),
    querySelectorAll: (sel) => {
      if (sel === '[role="tab"]') return [tabUi, tabCli];
      if (sel === '[role="tabpanel"]') return [panelUi, panelCli];
      if (sel === 'video') return [videoEl];
      return [closeBtn, tabUi, tabCli, cliLink, videoEl];
    },
  });

  doc.getElementById = (id) => ({ myModal: modal, myBtn: trigger }[id] || null);
  const existingOnClick = () => 'kept';
  const win = { onclick: existingOnClick };

  vm.runInNewContext(code, { document: doc, window: win });
  assert.equal(win.onclick, existingOnClick);

  // Span opener is upgraded to focusable button semantics
  assert.equal(trigger.getAttribute('role'), 'button');
  assert.equal(trigger.getAttribute('tabindex'), '0');

  // Opening while activeElement is body still restores focus to #myBtn on close
  doc.activeElement = bodyEl;
  trigger.dispatch('click');
  assert.equal(modal.hidden, false);
  assert.equal(modal.style.display, 'flex');
  assert.equal(modal.getAttribute('aria-hidden'), 'false');
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.activeElement, closeBtn);

  // Focus outside modal pulls back to first (Tab) or last (Shift+Tab)
  doc.activeElement = bodyEl;
  let pulledForward = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { pulledForward = true; } });
  assert.equal(pulledForward, true);
  assert.equal(doc.activeElement, closeBtn);

  doc.activeElement = bodyEl;
  let pulledBack = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: () => { pulledBack = true; } });
  assert.equal(pulledBack, true);
  assert.equal(doc.activeElement, videoEl);

  // Forward Tab on <video controls> must NOT preventDefault so browser enters native controls
  videoEl.focus();
  let blockedVideoTab = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { blockedVideoTab = true; } });
  assert.equal(blockedVideoTab, false);

  // focusin staying on video leaves focus alone; escaping outside wraps to first control
  doc.dispatch('focusin', { target: videoEl });
  assert.equal(doc.activeElement, videoEl);
  doc.dispatch('focusin', { target: bodyEl });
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

  // With CLI tab active, last focusable is cliLink (not VIDEO), so forward Tab wraps directly
  cliLink.focus();
  let wrappedCli = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { wrappedCli = true; } });
  assert.equal(wrappedCli, true);
  assert.equal(doc.activeElement, closeBtn);

  // Shift+Tab from closeBtn wraps to cliLink
  let wrappedBack = false;
  closeBtn.focus();
  doc.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: () => { wrappedBack = true; } });
  assert.equal(wrappedBack, true);
  assert.equal(doc.activeElement, cliLink);

  // Escape closes, pauses video, restores overflow & focus to #myBtn (not body)
  doc.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
  assert.equal(videoEl.paused, true);
  assert.equal(modal.hidden, true);
  assert.equal(modal.getAttribute('aria-hidden'), 'true');
  assert.equal(doc.body.style.overflow, 'auto');
  assert.equal(doc.activeElement, trigger);

  // Keyboard Enter opens upgraded span opener
  let openedViaKey = false;
  trigger.dispatch('keydown', { key: 'Enter', preventDefault: () => { openedViaKey = true; } });
  assert.equal(openedViaKey, true);
  assert.equal(modal.hidden, false);

  // Missing elements do not throw
  const emptyDoc = {
    body: { style: {} },
    getElementById: () => null,
    addEventListener: () => {},
  };
  vm.runInNewContext(code, { document: emptyDoc, window: {} });
});

test('video-modal escapes metadata, normalizes relative paths, blocks unsafe URLs, and matches Jekyll 4.4.1', { skip: !hasJekyll }, () => {
  const tpl = read('_includes', 'video-modal.html');

  // Exact relative-path form used by collections/_pages/video.html
  const relHtml = liquid.parseAndRenderSync(tpl, {
    site: { baseurl: '' },
    include: {
      title: 'Cloud Native Patterns',
      video: 'assets/images/patterns/service-mesh-patterns-clip.mov',
      type: 'mp4',
    },
  });
  assert.match(relHtml, /<source src="\/assets\/images\/patterns\/service-mesh-patterns-clip\.mov" type="video\/mp4">/);

  // With non-empty site.baseurl
  const baseUrlHtml = liquid.parseAndRenderSync(tpl, {
    site: { baseurl: '/meshery' },
    include: {
      title: 'Cloud Native Patterns',
      video: 'assets/images/patterns/service-mesh-patterns-clip.mov',
      type: 'mp4',
    },
  });
  assert.match(baseUrlHtml, /<source src="\/meshery\/assets\/images\/patterns\/service-mesh-patterns-clip\.mov" type="video\/mp4">/);

  // Unsafe URLs remain blocked
  for (const badVideo of [
    'javascript:alert(3)',
    'data:text/html,<script>alert(1)</script>',
    '//evil.example/video.mp4',
    'assets\\evil.mp4',
  ]) {
    const unsafeHtml = liquid.parseAndRenderSync(tpl, {
      site: { baseurl: '' },
      include: {
        title: 'Title <script>alert(1)</script>',
        content: '<img src=x onerror=alert(2)>',
        video: badVideo,
        type: 'mp4" onerror="alert(4)',
      },
    });
    assert.doesNotMatch(unsafeHtml, /<script>alert\(1\)<\/script>/);
    assert.doesNotMatch(unsafeHtml, /<img src=x onerror=alert\(2\)>/);
    assert.doesNotMatch(unsafeHtml, /<source\b/, `expected no <source> for ${badVideo}`);
  }
  assert.match(relHtml, /role="dialog"[^>]*aria-modal="true"[^>]*aria-hidden="true"[^>]*hidden/);
  assert.match(relHtml, /<button type="button" class="close-video" aria-label="Close video dialog"/);

  const rubyProgram = `
    require "json"
    require "jekyll"

    payload = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => payload["root"], "baseurl" => payload["baseurl"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset
    parsed = site.liquid_renderer.file("video-modal.html").parse(payload["tpl"])
    out = parsed.render!(
      { "site" => { "baseurl" => payload["baseurl"] }, "include" => payload["include"] },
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
      baseurl: '/sub',
      include: {
        title: 'Demo',
        content: '<b>safe text</b>',
        video: 'assets/images/patterns/service-mesh-patterns-clip.mov',
        type: 'mp4',
      },
    }),
    encoding: 'utf8',
  });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /&lt;b&gt;safe text&lt;\/b&gt;/);
  assert.match(res.stdout, /<source src="\/sub\/assets\/images\/patterns\/service-mesh-patterns-clip\.mov" type="video\/mp4">/);
});

test('video-modal.js locks body scroll, traps outside focus, lets forward Tab enter video, and preserves window.onclick', () => {
  const code = read('assets', 'js', 'video-modal.js');
  const docListeners = {};
  const bodyEl = { style: { overflow: 'scroll' }, focus() { doc.activeElement = bodyEl; } };
  const doc = {
    body: bodyEl,
    documentElement: {},
    activeElement: null,
    addEventListener: (type, fn) => {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    dispatch: (type, event = {}) => {
      (docListeners[type] || []).forEach((fn) => fn(event));
    },
  };
  const trigger = makeElement({ id: 'video-modal', tagName: 'BUTTON', doc });
  const closeBtn = makeElement({ className: 'close-video', tagName: 'BUTTON', doc });
  const video = makeElement({ id: 'video', tagName: 'VIDEO', doc });
  video.paused = true;
  video.play = () => Promise.reject(new Error('autoplay blocked'));
  video.pause = function () { this.paused = true; };

  const insideSet = new Set([closeBtn, video]);
  const modal = makeElement({
    id: 'modal',
    doc,
    hidden: true,
    attrs: { 'aria-hidden': 'true' },
    contains: (el) => insideSet.has(el),
    querySelector: (sel) => (sel === '.close-video' ? closeBtn : null),
    querySelectorAll: () => [closeBtn, video],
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
  assert.equal(doc.body.style.overflow, 'hidden');
  assert.equal(doc.activeElement, closeBtn);

  // Outside activeElement is pulled back on Tab / Shift+Tab
  doc.activeElement = bodyEl;
  let pulledFirst = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { pulledFirst = true; } });
  assert.equal(pulledFirst, true);
  assert.equal(doc.activeElement, closeBtn);

  doc.activeElement = bodyEl;
  let pulledLast = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: true, preventDefault: () => { pulledLast = true; } });
  assert.equal(pulledLast, true);
  assert.equal(doc.activeElement, video);

  // Forward Tab on video does not preventDefault; focusin outside wraps back to closeBtn
  let blockedVideoTab = false;
  doc.dispatch('keydown', { key: 'Tab', shiftKey: false, preventDefault: () => { blockedVideoTab = true; } });
  assert.equal(blockedVideoTab, false);
  doc.dispatch('focusin', { target: bodyEl });
  assert.equal(doc.activeElement, closeBtn);

  // Backdrop close restores body overflow and focus
  modal.dispatch('click', { target: modal });
  assert.equal(modal.hidden, true);
  assert.equal(modal.getAttribute('aria-hidden'), 'true');
  assert.equal(doc.body.style.overflow, 'scroll');
  assert.equal(doc.activeElement, trigger);

  // Escape close restores body overflow and focus
  trigger.dispatch('click');
  assert.equal(doc.body.style.overflow, 'hidden');
  doc.dispatch('keydown', { key: 'Escape', preventDefault: () => {} });
  assert.equal(modal.hidden, true);
  assert.equal(doc.body.style.overflow, 'scroll');
  assert.equal(doc.activeElement, trigger);
});
