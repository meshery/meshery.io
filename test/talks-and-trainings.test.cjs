'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const yaml = require('js-yaml');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const includesDir = path.join(repoRoot, '_includes');
const talksPagePath = path.join(repoRoot, 'collections', '_pages', 'talks-and-trainings.html');
const talksJsPath = path.join(repoRoot, 'assets', 'js', 'talks-presentations.js');
const talksDataPath = path.join(repoRoot, '_data', 'talks.yml');

const talksPageSource = fs.readFileSync(talksPagePath, 'utf8');
const talksBodyTemplate = talksPageSource.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
const talksJsSource = fs.readFileSync(talksJsPath, 'utf8');

function createLiquid() {
  const engine = new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });

  engine.registerFilter('relative_url', (url) => url);
  engine.registerFilter('slugify', (str) =>
    String(str ?? '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
  );

  return engine;
}

const liquid = createLiquid();

function buildRubyEnv() {
  const bundleBase = path.join(repoRoot, 'vendor', 'bundle', 'ruby');
  const vendorGems = fs.existsSync(bundleBase)
    ? fs.readdirSync(bundleBase).map((entry) => path.join(bundleBase, entry))
    : [];
  const gemPath = [...vendorGems, process.env.GEM_PATH].filter(Boolean).join(path.delimiter);
  return { ...process.env, GEM_PATH: gemPath };
}

const rubyEnv = buildRubyEnv();
const hasRuby = spawnSync('ruby', ['-v'], { encoding: 'utf8' }).status === 0;
const hasJekyllAndNokogiri =
  hasRuby &&
  spawnSync('ruby', ['-'], {
    cwd: repoRoot,
    env: rubyEnv,
    input: 'require "jekyll"; require "nokogiri"',
    encoding: 'utf8',
  }).status === 0;

function renderTalksPage(talks) {
  return liquid.parseAndRenderSync(talksBodyTemplate, {
    site: {
      baseurl: '',
      data: { talks },
    },
  });
}

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (name) => set.has(name),
  };
}

function createTalksDom() {
  const listeners = { window: {}, document: {} };
  const body = { classList: createClassList(), tagName: 'BODY', children: [] };
  let activeElement = body;

  function makeElement(id, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const elListeners = {};
    const el = {
      id,
      tagName: opts.tagName || 'DIV',
      style: { ...(opts.style || {}) },
      classList: createClassList(opts.classes || []),
      children: opts.children || [],
      parentNode: opts.parentNode || null,
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
      setAttribute(name, value) {
        attrs[name] = String(value);
        if (name === 'src') {
          currentSrc = String(value);
          el.srcSetCount = (el.srcSetCount || 0) + 1;
        }
      },
      removeAttribute(name) {
        delete attrs[name];
        if (name === 'src') {
          currentSrc = '';
        }
      },
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name);
      },
      addEventListener(type, fn) {
        elListeners[type] = elListeners[type] || [];
        elListeners[type].push(fn);
      },
      click() {
        activeElement = el;
        for (const fn of elListeners.click || []) {
          fn({ target: el, currentTarget: el, preventDefault() {} });
        }
      },
      closest(selector) {
        return selector === '.modal-window' ? el._closestModal || null : null;
      },
      querySelector(selector) {
        if (selector === '.modal-close') return opts.closeButton || null;
        if (selector === 'iframe') return opts.iframe || null;
        if (selector === '.modal-focus-sentinel') return opts.sentinel || null;
        return null;
      },
      querySelectorAll() {
        return opts.focusable || [];
      },
      contains(target) {
        return target === el || (opts.focusable || []).includes(target);
      },
      focus() {
        el.focusCount += 1;
        activeElement = el;
        for (const fn of elListeners.focus || []) {
          fn({ target: el, currentTarget: el });
        }
      },
      focusCount: 0,
    };

    let currentSrc = Object.prototype.hasOwnProperty.call(attrs, 'src') ? attrs.src : '';
    if (opts.tagName === 'IFRAME') {
      el.srcSetCount = 0;
      Object.defineProperty(el, 'src', {
        get() {
          return currentSrc;
        },
        set(val) {
          currentSrc = String(val);
          attrs.src = currentSrc;
          el.srcSetCount += 1;
        },
      });
    }

    return el;
  }

  function buildModalBundle(id, videoSrc, includeSlides = true) {
    const cell = makeElement(`${id}-cell`, { tagName: 'TD' });
    const closeBtn = makeElement(`${id}-close`, { classes: ['modal-close', 'close'], tagName: 'BUTTON' });
    const iframe = makeElement(`${id}-iframe`, {
      tagName: 'IFRAME',
      attrs: { 'data-src': videoSrc },
    });
    const slidesLink = includeSlides ? makeElement(`${id}-slides`, { tagName: 'A' }) : null;
    const sentinel = makeElement(`${id}-sentinel`, {
      classes: ['modal-focus-sentinel'],
      tagName: 'SPAN',
      attrs: { tabindex: '-1', 'aria-hidden': 'true' },
    });
    const trigger = makeElement(`${id}-trigger`, {
      classes: ['recording-trigger'],
      tagName: 'BUTTON',
      parentNode: cell,
      attrs: { 'data-modal-id': id, 'aria-expanded': 'false' },
    });
    const modal = makeElement(id, {
      classes: ['modal-window'],
      parentNode: cell,
      attrs: { 'aria-hidden': 'true', inert: '' },
      style: { visibility: 'hidden', opacity: '0', pointerEvents: 'none' },
      closeButton: closeBtn,
      iframe,
      sentinel,
      focusable: includeSlides ? [closeBtn, iframe, slidesLink] : [closeBtn, iframe],
    });
    closeBtn._closestModal = modal;
    sentinel._closestModal = modal;
    cell.children = [trigger, modal];
    return { cell, trigger, modal, closeBtn, iframe, slidesLink, sentinel };
  }

  const first = buildModalBundle('modal-presentations-first-1', 'https://www.youtube.com/embed/one', true);
  const second = buildModalBundle('modal-trainings-second-2', 'https://www.youtube-nocookie.com/embed/two', false);
  const tableWrapper = makeElement('talks-wrap', { children: [first.cell, second.cell], parentNode: body });
  first.cell.parentNode = tableWrapper;
  second.cell.parentNode = tableWrapper;
  const outsideLink = makeElement('outside-link', { tagName: 'A', parentNode: body });
  body.children = [tableWrapper, outsideLink];

  const modals = [first.modal, second.modal];
  const triggers = [first.trigger, second.trigger];
  const closeButtons = [first.closeBtn, second.closeBtn];
  const sentinels = [first.sentinel, second.sentinel];
  const byId = {
    [first.modal.id]: first.modal,
    [second.modal.id]: second.modal,
  };

  const doc = {
    readyState: 'complete',
    body,
    get activeElement() {
      return activeElement;
    },
    set activeElement(node) {
      activeElement = node;
    },
    getElementById(id) {
      return byId[id] || null;
    },
    querySelectorAll(selector) {
      if (selector === '.modal-window') return modals;
      if (selector === '[data-modal-id]') return triggers;
      if (selector === '.modal-close') return closeButtons;
      if (selector === '.modal-focus-sentinel') return sentinels;
      return [];
    },
    addEventListener(type, fn) {
      listeners.document[type] = listeners.document[type] || [];
      listeners.document[type].push(fn);
    },
  };

  const win = {
    document: doc,
    addEventListener(type, fn) {
      listeners.window[type] = listeners.window[type] || [];
      listeners.window[type].push(fn);
    },
  };

  return {
    window: win,
    document: doc,
    first,
    second,
    outsideLink,
    dispatch(target, type, eventObj) {
      const evt = {
        preventDefaultCalled: false,
        preventDefault() {
          this.preventDefaultCalled = true;
        },
        ...eventObj,
      };
      for (const handler of listeners[target][type] || []) {
        handler(evt);
      }
      return evt;
    },
  };
}

test('talks-and-trainings renders lazy data-src iframes, YouTube host allowlist, sentinel, and sanitized URLs via LiquidJS', () => {
  const html = renderTalksPage([
    {
      title: 'Shared Topic <img src=x onerror=alert(1)>',
      video: 'https://www.youtube.com/watch?v=abc',
      embeded_video: 'https://www.youtube.com/embed/abc',
      presentation: 'https://docs.google.com/presentation/d/safe',
      presenter1: 'Alice <b>Dev</b>',
      presenter2: 'Bob',
    },
    {
      title: 'Shared Topic <img src=x onerror=alert(1)>',
      type: 'tutorial',
      video: 'https://www.youtube.com/watch?v=def',
      embeded_video: 'https://www.youtube-nocookie.com/embed/def',
      presentation: 'javascript:alert(1)',
      presenter1: 'Carol',
    },
    {
      title: 'Blocked Non-YouTube Embed',
      video: 'https://evil.example/watch',
      embeded_video: 'https://evil.example/embed/123',
      presenter1: 'Eve',
    },
    {
      title: 'Blocked Empty YouTube Embed',
      video: 'https://www.youtube.com/watch',
      embeded_video: 'https://www.youtube.com/embed/',
      presenter1: 'Mallory',
    },
    {
      title: 'Blocked JS Embed',
      video: 'https://www.youtube.com/watch?v=bad',
      embeded_video: 'javascript:alert(document.domain)',
      presentation: 'https://example.com/slides" onclick="alert(1)',
      presenter1: 'Trent',
    },
  ]);

  assert.doesNotMatch(html, /<img[^>]*data-modal-id=/);
  assert.doesNotMatch(html, /<iframe[^>]*\ssrc="/);
  assert.doesNotMatch(html, /evil\.example\/embed/);
  assert.doesNotMatch(html, /data-src="https:\/\/www\.youtube\.com\/embed\/"/);
  assert.doesNotMatch(html, /javascript:alert/);
  assert.doesNotMatch(html, /<img src=x onerror=alert\(1\)>/);
  assert.doesNotMatch(html, /<b>Dev<\/b>/);

  const triggers = [...html.matchAll(/data-modal-id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(triggers.length, 2);
  assert.notEqual(triggers[0], triggers[1]);

  const dialogIds = [...html.matchAll(/<div[^>]*class="modal-window"[^>]*>/g)].map(
    (m) => m[0].match(/id="([^"]+)"/)?.[1]
  );
  assert.deepEqual(dialogIds, triggers);
  assert.match(html, /data-src="https:\/\/www\.youtube\.com\/embed\/abc"/);
  assert.match(html, /data-src="https:\/\/www\.youtube-nocookie\.com\/embed\/def"/);
  assert.match(html, /<span class="modal-focus-sentinel" tabindex="-1" aria-hidden="true"><\/span>/);
  assert.match(html, /href="https:\/\/docs\.google\.com\/presentation\/d\/safe"/);
  assert.doesNotMatch(html, /href="https:\/\/example\.com\/slides" onclick=/);
});

test('all live entries in _data/talks.yml render accessible controls, lazy data-src, and safe YouTube embeds in Jekyll HTML5', { skip: !hasJekyllAndNokogiri }, () => {
  const talksData = yaml.load(fs.readFileSync(talksDataPath, 'utf8'));
  const result = spawnSync(
    'ruby',
    ['-'],
    {
      cwd: repoRoot,
      env: rubyEnv,
      input: `
        require "json"
        require "jekyll"
        require "nokogiri"
        require "yaml"

        config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true)
        site = Jekyll::Site.new(config)
        site.reset
        site.data["talks"] = YAML.safe_load(
          File.read(${JSON.stringify(talksDataPath)}, encoding: "UTF-8"),
          permitted_classes: [Date, Time]
        )

        tpl = site.liquid_renderer.file("talks-and-trainings.html").parse(${JSON.stringify(talksBodyTemplate)})
        rendered = tpl.render!(site.site_payload, :registers => { :site => site }, :strict_filters => true)
        doc = Nokogiri::HTML5.fragment(rendered)

        triggers = doc.css("button.recording-trigger[data-modal-id]")
        legacy_img_triggers = doc.css("img[data-modal-id]")
        modals = doc.css(".modal-window")
        close_buttons = doc.css(".modal-window button.modal-close")
        iframes = doc.css(".modal-window iframe")
        sentinels = doc.css(".modal-window .modal-focus-sentinel")
        target_blank = doc.css('a[target="_blank"]')

        payload = {
          triggerCount: triggers.length,
          legacyImgTriggers: legacy_img_triggers.length,
          modalCount: modals.length,
          uniqueModalIds: modals.map { |m| m["id"] }.uniq.length,
          triggersHaveButtonType: triggers.all? { |b| b["type"] == "button" && b["aria-haspopup"] == "dialog" && b["aria-expanded"] == "false" && !b["aria-label"].to_s.empty? },
          triggersMatchModals: triggers.map { |b| b["data-modal-id"] } == modals.map { |m| m["id"] } && triggers.map { |b| b["aria-controls"] } == modals.map { |m| m["id"] },
          modalsAccessible: modals.all? { |m| m["role"] == "dialog" && m["aria-modal"] == "true" && m["aria-hidden"] == "true" && m.has_attribute?("inert") && !m.at_css("#" + m["aria-labelledby"].to_s).nil? },
          closeButtonsValid: close_buttons.length == modals.length && close_buttons.all? { |c| c["type"] == "button" && !c["aria-label"].to_s.empty? },
          iframeDataSrcsValid: iframes.length == modals.length && iframes.all? { |f| !f.has_attribute?("src") && f["data-src"].to_s.start_with?("https://www.youtube.com/embed/") && !f["title"].to_s.empty? },
          sentinelsValid: sentinels.length == modals.length && sentinels.all? { |s| s["tabindex"] == "-1" && s["aria-hidden"] == "true" },
          missingRelNoopener: target_blank.count { |a| rels = a["rel"].to_s.split; !(rels.include?("noopener") && rels.include?("noreferrer")) },
          duplicateHeadingH1: modals.css("h1").length
        }
        puts JSON.generate(payload)
      `,
      encoding: 'utf8',
    }
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout.trim());

  const expectedVideos = talksData.filter((item) => Boolean(item.video && item.embeded_video)).length;
  assert.equal(parsed.legacyImgTriggers, 0);
  assert.equal(parsed.triggerCount, expectedVideos);
  assert.equal(parsed.modalCount, expectedVideos);
  assert.equal(parsed.uniqueModalIds, expectedVideos);
  assert.equal(parsed.triggersHaveButtonType, true);
  assert.equal(parsed.triggersMatchModals, true);
  assert.equal(parsed.modalsAccessible, true);
  assert.equal(parsed.closeButtonsValid, true);
  assert.equal(parsed.iframeDataSrcsValid, true);
  assert.equal(parsed.sentinelsValid, true);
  assert.equal(parsed.missingRelNoopener, 0);
  assert.equal(parsed.duplicateHeadingH1, 0);
});

test('talks-presentations.js loads iframe lazily, isolates outside inert state, traps focus via sentinel, and preserves window.onclick', () => {
  const dom = createTalksDom();
  let existingClicks = 0;
  const existingOnClick = () => {
    existingClicks += 1;
  };
  dom.window.onclick = existingOnClick;

  const sandbox = {
    window: dom.window,
    document: dom.document,
    WeakMap,
  };
  vm.runInNewContext(talksJsSource, sandbox);
  vm.runInNewContext(talksJsSource, sandbox);

  assert.equal(dom.window.onclick, existingOnClick);
  dom.window.onclick();
  assert.equal(existingClicks, 1);

  // Closed iframes do not have a live src until opened
  assert.equal(dom.first.iframe.hasAttribute('src'), false);
  assert.equal(dom.second.iframe.hasAttribute('src'), false);
  assert.equal(dom.first.sentinel.getAttribute('tabindex'), '-1');
  assert.equal(dom.outsideLink.hasAttribute('inert'), false);

  dom.dispatch('window', 'click', { target: dom.outsideLink });
  assert.equal(dom.first.iframe.srcSetCount, 0);
  assert.equal(dom.second.iframe.srcSetCount, 0);
  const idleEscape = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(idleEscape.preventDefaultCalled, false);

  // Opening first modal loads src from data-src, enables sentinel, marks outside inert, focuses close button
  dom.first.trigger.click();
  assert.equal(dom.first.modal.style.visibility, 'visible');
  assert.equal(dom.first.modal.classList.contains('is-open'), true);
  assert.equal(dom.first.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.first.modal.hasAttribute('inert'), false);
  assert.equal(dom.first.iframe.src, 'https://www.youtube.com/embed/one');
  assert.equal(dom.second.iframe.hasAttribute('src'), false);
  assert.equal(dom.first.sentinel.getAttribute('tabindex'), '0');
  assert.equal(dom.first.trigger.hasAttribute('inert'), true);
  assert.equal(dom.outsideLink.hasAttribute('inert'), true);
  assert.equal(dom.first.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.activeElement, dom.first.closeBtn);

  // Tab trap pulls external focus in and wraps forward/backward at edges
  dom.document.activeElement = dom.outsideLink;
  const pullIn = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(pullIn.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.first.closeBtn);

  const wrapBack = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(wrapBack.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.first.slidesLink);

  const wrapForward = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(wrapForward.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.first.closeBtn);

  // Escape closes ONLY open modal, clears iframe src, restores outside inert state and trigger focus
  const escapeEvt = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(escapeEvt.preventDefaultCalled, true);
  assert.equal(dom.first.modal.style.visibility, 'hidden');
  assert.equal(dom.first.modal.classList.contains('is-open'), false);
  assert.equal(dom.first.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.first.modal.hasAttribute('inert'), true);
  assert.equal(dom.first.iframe.hasAttribute('src'), false);
  assert.equal(dom.first.sentinel.getAttribute('tabindex'), '-1');
  assert.equal(dom.first.trigger.hasAttribute('inert'), false);
  assert.equal(dom.outsideLink.hasAttribute('inert'), false);
  assert.equal(dom.first.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.first.trigger);
  assert.equal(dom.second.iframe.srcSetCount, 0);

  // Opening second modal (no slides link) -> Tab leaving iframe lands on sentinel and wraps back to close button
  dom.second.trigger.click();
  assert.equal(dom.second.iframe.src, 'https://www.youtube-nocookie.com/embed/two');
  assert.equal(dom.second.sentinel.getAttribute('tabindex'), '0');
  dom.second.sentinel.focus();
  assert.equal(dom.document.activeElement, dom.second.closeBtn);

  // Backdrop click on closed modal is ignored; clicking open second modal backdrop closes and clears src
  dom.dispatch('window', 'click', { target: dom.first.modal });
  assert.equal(dom.second.modal.getAttribute('aria-hidden'), 'false');
  dom.dispatch('window', 'click', { target: dom.second.modal });
  assert.equal(dom.second.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.second.iframe.hasAttribute('src'), false);
  assert.equal(dom.outsideLink.hasAttribute('inert'), false);
  assert.equal(dom.document.activeElement, dom.second.trigger);

  assert.equal(dom.window.onclick, existingOnClick);
});
