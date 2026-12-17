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
const talksData = yaml.load(fs.readFileSync(talksDataPath, 'utf8'));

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
  const body = { classList: createClassList() };
  let activeElement = body;

  function makeElement(id, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const elListeners = {};
    const el = {
      id,
      style: { ...(opts.style || {}) },
      classList: createClassList(opts.classes || []),
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
      setAttribute(name, value) {
        attrs[name] = String(value);
      },
      removeAttribute(name) {
        delete attrs[name];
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
        return selector === '.modal-window' ? opts.modal || null : null;
      },
      querySelector(selector) {
        if (selector === '.modal-close') return opts.closeButton || null;
        if (selector === 'iframe') return opts.iframe || null;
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
      },
      focusCount: 0,
    };

    if (Object.prototype.hasOwnProperty.call(opts, 'src')) {
      let currentSrc = opts.src;
      el.srcSetCount = 0;
      Object.defineProperty(el, 'src', {
        get() {
          return currentSrc;
        },
        set(val) {
          currentSrc = String(val);
          el.srcSetCount += 1;
        },
      });
    }

    return el;
  }

  function buildModalBundle(id, videoSrc) {
    const closeBtn = makeElement(`${id}-close`, { classes: ['modal-close', 'close'] });
    const iframe = makeElement(`${id}-iframe`, { src: videoSrc });
    const slidesLink = makeElement(`${id}-slides`);
    const modal = makeElement(id, {
      classes: ['modal-window'],
      attrs: { 'aria-hidden': 'true', inert: '' },
      style: { visibility: 'hidden', opacity: '0', pointerEvents: 'none' },
      closeButton: closeBtn,
      iframe,
      focusable: [closeBtn, iframe, slidesLink],
    });
    const trigger = makeElement(`${id}-trigger`, {
      classes: ['recording-trigger'],
      attrs: { 'data-modal-id': id, 'aria-expanded': 'false' },
    });
    closeBtn.closest = (selector) => (selector === '.modal-window' ? modal : null);
    return { trigger, modal, closeBtn, iframe, slidesLink };
  }

  const first = buildModalBundle('modal-presentations-first-1', 'https://www.youtube.com/embed/one');
  const second = buildModalBundle('modal-trainings-second-2', 'https://www.youtube.com/embed/two');
  const outsideLink = makeElement('outside-link');

  const modals = [first.modal, second.modal];
  const triggers = [first.trigger, second.trigger];
  const closeButtons = [first.closeBtn, second.closeBtn];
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

test('talks-and-trainings renders semantic buttons, unique dialog IDs, and sanitized URLs via LiquidJS', () => {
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
      embeded_video: 'https://www.youtube.com/embed/def',
      presentation: 'javascript:alert(1)',
      presenter1: 'Carol',
    },
    {
      title: 'Blocked Embed',
      video: 'https://www.youtube.com/watch?v=bad',
      embeded_video: 'javascript:alert(document.domain)',
      presentation: 'https://example.com/slides" onclick="alert(1)',
      presenter1: 'Mallory',
    },
  ]);

  assert.doesNotMatch(html, /<img[^>]*data-modal-id=/);
  assert.doesNotMatch(html, /src=https:/);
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
  assert.match(html, /href="https:\/\/docs\.google\.com\/presentation\/d\/safe"/);
  assert.doesNotMatch(html, /href="https:\/\/example\.com\/slides" onclick=/);
});

test('all live entries in _data/talks.yml render accessible controls and safe embed URLs in Jekyll HTML5', { skip: !hasJekyllAndNokogiri }, () => {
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
          iframeSrcsValid: iframes.length == modals.length && iframes.all? { |f| f["src"].to_s.start_with?("https://www.youtube.com/embed/") && !f["title"].to_s.empty? },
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
  assert.equal(parsed.iframeSrcsValid, true);
  assert.equal(parsed.missingRelNoopener, 0);
  assert.equal(parsed.duplicateHeadingH1, 0);
});

test('talks-presentations.js manages dialog state, focus trap, Escape, single-iframe reset, and preserves window.onclick', () => {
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
  // Loading again must be idempotent without registering duplicate handlers
  vm.runInNewContext(talksJsSource, sandbox);

  assert.equal(dom.window.onclick, existingOnClick);
  dom.window.onclick();
  assert.equal(existingClicks, 1);

  // Clicking unrelated element when all modals are closed resets zero iframes
  dom.dispatch('window', 'click', { target: dom.outsideLink });
  assert.equal(dom.first.iframe.srcSetCount, 0);
  assert.equal(dom.second.iframe.srcSetCount, 0);
  const idleEscape = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(idleEscape.preventDefaultCalled, false);

  // Opening first modal sets visible/ARIA state, focuses close button, and locks body scroll
  dom.first.trigger.click();
  assert.equal(dom.first.modal.style.visibility, 'visible');
  assert.equal(dom.first.modal.classList.contains('is-open'), true);
  assert.equal(dom.first.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.first.modal.hasAttribute('inert'), false);
  assert.equal(dom.first.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.activeElement, dom.first.closeBtn);

  // Tab trap pulls outside focus back in and wraps forward/backward at edges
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

  // Escape closes ONLY the open modal, restores focus and ARIA/inert state, and resets only its iframe
  const escapeEvt = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(escapeEvt.preventDefaultCalled, true);
  assert.equal(dom.first.modal.style.visibility, 'hidden');
  assert.equal(dom.first.modal.classList.contains('is-open'), false);
  assert.equal(dom.first.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.first.modal.hasAttribute('inert'), true);
  assert.equal(dom.first.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.first.trigger);
  assert.equal(dom.first.iframe.srcSetCount, 1);
  assert.equal(dom.second.iframe.srcSetCount, 0);

  // Opening second modal and clicking its backdrop closes only second modal without touching first iframe
  dom.second.trigger.click();
  assert.equal(dom.second.modal.getAttribute('aria-hidden'), 'false');
  dom.dispatch('window', 'click', { target: dom.first.modal });
  assert.equal(dom.second.modal.getAttribute('aria-hidden'), 'false');
  dom.dispatch('window', 'click', { target: dom.second.modal });
  assert.equal(dom.second.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.activeElement, dom.second.trigger);
  assert.equal(dom.first.iframe.srcSetCount, 1);
  assert.equal(dom.second.iframe.srcSetCount, 1);

  assert.equal(dom.window.onclick, existingOnClick);
});
