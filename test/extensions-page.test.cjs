'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const yaml = require('js-yaml');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const root = path.join(__dirname, '..');
const includesDir = path.join(root, '_includes');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');

const scriptPattern = /<script[^>]+thumbnail-clickable\.js/g;

function createLiquid() {
  const engine = new Liquid({
    root: includesDir,
    extname: '.html',
    strictFilters: true,
    jekyllInclude: true,
  });

  engine.registerFilter('relative_url', (url) => url);
  engine.registerFilter('url_decode', (str) =>
    decodeURIComponent(String(str || '').replace(/\+/g, ' '))
  );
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
  const bundleBase = path.join(root, 'vendor', 'bundle', 'ruby');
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
    cwd: root,
    env: rubyEnv,
    input: 'require "jekyll"; require "nokogiri"',
    encoding: 'utf8',
  }).status === 0;

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (name) => set.has(name),
  };
}

function createExtensionsDom() {
  const listeners = {
    window: { capture: [], bubble: {} },
    document: { capture: {}, bubble: {} },
  };
  const bodyChildren = [];
  const body = {
    style: {},
    classList: createClassList(),
    children: bodyChildren,
    appendChild(node) {
      bodyChildren.push(node);
      return node;
    },
    contains(node) {
      return bodyChildren.includes(node);
    },
    removeChild(node) {
      const idx = bodyChildren.indexOf(node);
      if (idx > -1) bodyChildren.splice(idx, 1);
    },
  };
  let activeElement = body;

  function makeElement(id, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const elListeners = {};
    const el = {
      tagName: String(opts.tagName || 'div').toUpperCase(),
      id,
      className: '',
      style: { ...(opts.style || {}) },
      children: [],
      attributes: attrs,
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
      appendChild(child) {
        el.children.push(child);
        return child;
      },
      addEventListener(type, fn) {
        elListeners[type] = elListeners[type] || [];
        elListeners[type].push(fn);
      },
      dispatchLocal(type, eventObj = {}) {
        const evt = {
          target: el,
          currentTarget: el,
          defaultPrevented: false,
          preventDefaultCalled: false,
          preventDefault() {
            this.defaultPrevented = true;
            this.preventDefaultCalled = true;
          },
          ...eventObj,
        };
        for (const fn of elListeners[type] || []) {
          fn(evt);
        }
        return evt;
      },
      click() {
        activeElement = el;
        if (typeof el.onclick === 'function') {
          el.onclick();
        }
        return el.dispatchLocal('click');
      },
      closest(selector) {
        return selector === '.modal-window' ? opts.modal || null : null;
      },
      querySelector(selector) {
        if (selector === '.modal-close') return opts.closeButton || null;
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
    return el;
  }

  function makePair(slug) {
    const modalId = `open-modal-${slug}`;
    const closeBtn = makeElement(`${modalId}-close`, { classes: ['modal-close', 'close'] });
    const titleLink = makeElement(`${modalId}-title-link`);
    const visitLink = makeElement(`${modalId}-visit-link`);
    const modal = makeElement(modalId, {
      classes: ['modal-window', 'extension-modal'],
      attrs: { 'aria-hidden': 'true', inert: '' },
      style: { visibility: 'hidden', opacity: '0', pointerEvents: 'none' },
      closeButton: closeBtn,
      focusable: [closeBtn, titleLink, visitLink],
    });
    const trigger = makeElement(`trigger-${slug}`, {
      tagName: 'button',
      classes: ['extension-card-trigger'],
      attrs: { type: 'button', 'data-modal-id': modalId, 'aria-expanded': 'false' },
    });
    closeBtn.closest = (selector) => (selector === '.modal-window' ? modal : null);
    return { modal, trigger, closeBtn, titleLink, visitLink };
  }

  const alpha = makePair('alpha');
  const beta = makePair('beta');
  const outside = makeElement('outside');
  const modals = [alpha.modal, beta.modal];
  const triggers = [alpha.trigger, beta.trigger];
  const closeButtons = [alpha.closeBtn, beta.closeBtn];
  const byId = {
    [alpha.modal.id]: alpha.modal,
    [beta.modal.id]: beta.modal,
  };

  function findFullscreenOverlay() {
    return (
      bodyChildren.find(
        (node) =>
          (node.getAttribute && node.getAttribute('data-fullscreen-image') === 'true') ||
          String(node.id || '').startsWith('fullScreenImageContainer')
      ) || null
    );
  }

  const doc = {
    readyState: 'complete',
    body,
    get activeElement() {
      return activeElement;
    },
    set activeElement(node) {
      activeElement = node;
    },
    createElement(tagName) {
      return makeElement('', { tagName });
    },
    getElementById(id) {
      if (byId[id]) return byId[id];
      return bodyChildren.find((node) => node.id === id) || null;
    },
    querySelector(selector) {
      if (String(selector || '').includes('data-fullscreen-image')) {
        return findFullscreenOverlay();
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.modal-window') return modals;
      if (selector === '[data-modal-id]') return triggers;
      if (selector === '.modal-close') return closeButtons;
      return [];
    },
    addEventListener(type, fn, capture = false) {
      const phase = capture ? listeners.document.capture : listeners.document.bubble;
      phase[type] = phase[type] || [];
      phase[type].push(fn);
    },
    removeEventListener(type, fn, capture = false) {
      const phase = capture ? listeners.document.capture : listeners.document.bubble;
      phase[type] = (phase[type] || []).filter((listener) => listener !== fn);
    },
  };

  const win = {
    document: doc,
    addEventListener(type, fn) {
      listeners.window.bubble[type] = listeners.window.bubble[type] || [];
      listeners.window.bubble[type].push(fn);
    },
  };

  return {
    window: win,
    document: doc,
    alpha,
    beta,
    outside,
    dispatch(target, type, eventObj = {}) {
      let immediateStopped = false;
      const evt = {
        defaultPrevented: false,
        preventDefaultCalled: false,
        preventDefault() {
          this.defaultPrevented = true;
          this.preventDefaultCalled = true;
        },
        stopPropagation() {},
        stopImmediatePropagation() {
          immediateStopped = true;
        },
        ...eventObj,
      };
      const phaseOrder =
        target === 'document'
          ? [listeners.document.capture[type] || [], listeners.document.bubble[type] || []]
          : [listeners.window.bubble[type] || []];
      for (const queue of phaseOrder) {
        for (const fn of [...queue]) {
          if (immediateStopped) break;
          fn(evt);
        }
        if (immediateStopped) break;
      }
      return evt;
    },
  };
}

// extensions/modal.html is rendered once per extension card. thumbnail-clickable.js
// declares top-level consts, so every load after the first throws
// "Identifier 'FALLBACK_IMAGE_URL' has already been declared".
test('extensions modal partial does not load thumbnail-clickable.js per card', () => {
  const partial = read('_includes', 'extensions', 'modal.html');
  assert.equal(partial.match(scriptPattern), null);
});

test('extensions page loads thumbnail-clickable.js exactly once', () => {
  const page = read('collections', '_pages', 'extensions.html');
  assert.equal((page.match(scriptPattern) || []).length, 1);
});

// single-page-extension.html escapes extensionInfo and extensionCaveats, so
// any markup in them is shown to readers as literal text.
test('extension descriptions contain no HTML tags', () => {
  const dir = path.join(root, 'collections', '_extensions');
  const tag = /<\/?[a-z][^>]*>/i;

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md'))) {
    const frontMatter = read('collections', '_extensions', file).match(/^---\r?\n([\s\S]*?)\r?\n---/);
    assert.ok(frontMatter, `${file} has no front matter`);
    const data = yaml.load(frontMatter[1]);
    for (const key of ['extensionInfo', 'extensionCaveats']) {
      assert.doesNotMatch(String(data[key] || ''), tag, `${file} ${key}`);
    }
  }
});

test('extensions modal and card escape XSS payloads, preserve line breaks, and block unsafe URLs', () => {
  const modalTpl = read('_includes', 'extensions', 'modal.html');

  const extension = {
    path: 'collections/_extensions/sample-ext.md',
    name: 'Sample <img src=x onerror=alert(1)>',
    type: 'GitOps',
    whiteImage: '/assets/images/white.svg',
    colorImage: '/assets/images/color.svg',
    extensionInfo: 'Line%20one%20%3Cscript%3Ealert(1)%3C%2Fscript%3E\nLine two',
    extensionCaveats: 'Caveat%20%3Cimg%20src%3Dx%20onerror%3Dalert(2)%3E',
    docsURL: 'javascript:alert(1)',
    URL: '/\\evil.example',
  };

  const cardHtml = liquid.parseAndRenderSync(
    '{% include extensions/card.html modal_key="sample-ext-1-1" %}',
    { extension, site: { baseurl: '' } }
  );
  const modalHtml = liquid.parseAndRenderSync(
    '{% include extensions/modal.html modal_key="sample-ext-1-1" %}',
    { extension, site: { baseurl: '' } }
  );

  assert.match(cardHtml, /<div class="card link">/);
  assert.doesNotMatch(cardHtml, /role="button"/);
  assert.match(cardHtml, /<h4 class="pattern-name">[^<]*<\/h4>/);
  assert.match(cardHtml, /<button[\s\S]*type="button"[\s\S]*class="extension-card-trigger"[\s\S]*aria-controls="open-modal-sample-ext-1-1"[\s\S]*data-modal-id="open-modal-sample-ext-1-1"/);
  assert.match(cardHtml, /data-logo-for-light="\/assets\/images\/white\.svg"/);
  assert.match(cardHtml, /data-logo-for-dark="\/assets\/images\/color\.svg"/);
  assert.doesNotMatch(cardHtml, /<img[^>]*extension-image[^>]*\bsrc="/);

  assert.match(modalHtml, /id="open-modal-sample-ext-1-1"/);
  assert.doesNotMatch(modalHtml, /id="open-modal"/);
  assert.doesNotMatch(modalHtml, /id="copy-url"/);
  assert.match(modalHtml, /id="copy-url-sample-ext-1-1"/);
  assert.match(modalHtml, /id="extension-actions-sample-ext-1-1"/);
  assert.match(modalHtml, /role="dialog"[\s\S]*aria-modal="true"[\s\S]*aria-labelledby="modal-title-sample-ext-1-1"[\s\S]*aria-hidden="true"/);
  assert.match(modalHtml, /Line one &lt;script&gt;alert\(1\)&lt;\/script&gt;<br\/>Line two/);
  assert.match(modalHtml, /Caveat &lt;img src=x onerror=alert\(2\)&gt;/);
  assert.doesNotMatch(modalHtml, /<script>alert\(1\)<\/script>/);
  assert.doesNotMatch(modalHtml, /<img src=x onerror=alert/);
  assert.doesNotMatch(modalHtml, /javascript:alert/);
  assert.doesNotMatch(modalHtml, /\/\\evil\.example/);
  assert.doesNotMatch(modalHtml, /Learn More|Visit/);
  assert.match(modalHtml, /alt="Sample &lt;img src=x onerror=alert\(1\)&gt; logo, select to enlarge"/);
  assert.match(modalHtml, /external-link_black\.svg" alt=""/);
  assert.doesNotMatch(modalHtml, /<<<<<<<|=======|>>>>>>>/);
  assert.match(modalHtml, /rel="noopener noreferrer"/);

  const safeExtension = {
    ...extension,
    docsURL: 'https://docs.meshery.io/extensions/sample',
    URL: 'https://meshery.io/extensions/sample-ext',
  };
  const safeModalHtml = liquid.parseAndRenderSync(modalTpl, { extension: safeExtension, site: { baseurl: '' } });
  assert.match(safeModalHtml, /<a[^>]*class="import-secondary extension-modal-action"[^>]*href="https:\/\/docs\.meshery\.io\/extensions\/sample"[^>]*>Learn More<\/a>/);
  assert.match(safeModalHtml, /<a[^>]*class="import extension-modal-action"[^>]*href="https:\/\/meshery\.io\/extensions\/sample-ext"[^>]*>Visit<\/a>/);
  assert.doesNotMatch(safeModalHtml, /<a[^>]*>\s*<button/);
  const pageTpl = read('collections', '_pages', 'extensions.html');
  const loopMatch = pageTpl.match(
    /\{\%\s*for group in categories\s*\%\}[\s\S]*?<\/section>\s*\{\%\s*endfor\s*\%\}/
  );
  assert.ok(loopMatch, 'extensions page loop should exist');
  const collisionHtml = liquid.parseAndRenderSync(loopMatch[0], {
    categories: [
      {
        name: 'Configuration',
        items: [
          {
            path: 'collections/_extensions/meshery_catalog.md',
            name: 'Meshery Underscore Catalog',
            type: 'Configuration',
            compatibility: [],
            whiteImage: '/a.svg',
            colorImage: '/b.svg',
          },
          {
            path: 'collections/_extensions/meshery-catalog.md',
            name: 'Meshery Hyphen Catalog',
            type: 'Configuration',
            compatibility: [],
            whiteImage: '/c.svg',
            colorImage: '/d.svg',
          },
        ],
      },
    ],
    site: { baseurl: '' },
  });
  const collisionIds = Array.from(collisionHtml.matchAll(/[\s<]id="([^"]+)"/g), (m) => m[1]);
  assert.equal(new Set(collisionIds).size, collisionIds.length);
  const triggerModalIds = Array.from(
    collisionHtml.matchAll(/data-modal-id="([^"]+)"/g),
    (m) => m[1]
  );
  assert.equal(new Set(triggerModalIds).size, 2);
});

test('extensions page syncs initial card logos to current theme immediately', () => {
  const pageTpl = read('collections', '_pages', 'extensions.html');
  const syncMatch = pageTpl.match(/(\(function syncInitialExtensionLogos\(\)[\s\S]*?\)\(\);)/);
  assert.ok(syncMatch, 'initial logo sync IIFE should exist on extensions page');

  for (const [isDark, expectedSrc] of [
    [false, '/assets/images/white.svg'],
    [true, '/assets/images/color.svg'],
  ]) {
    const logo = {
      src: '',
      dataset: {
        logoForLight: '/assets/images/white.svg',
        logoForDark: '/assets/images/color.svg',
      },
    };
    const sandbox = {
      document: {
        body: {
          classList: {
            contains: (name) => name === 'dark-mode' && isDark,
          },
        },
        querySelectorAll: (sel) => (sel === '.extensionCard .logo-dark-light' ? [logo] : []),
      },
    };
    vm.runInNewContext(syncMatch[1], sandbox);
    assert.equal(logo.src, expectedSrc);
  }
});

test('all live extensions render unique IDs, accessible controls, and valid links in Jekyll HTML5', { skip: !hasJekyllAndNokogiri }, () => {
  const dir = path.join(root, 'collections', '_extensions');
  const extensions = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const match = read('collections', '_extensions', f).match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const data = yaml.load(match[1]);
      return { ...data, path: `collections/_extensions/${f}` };
    })
    .filter((ext) => Boolean(ext.extensionInfo || ext.patternInfo));

  const combinedIncludeTpl =
    '{% for extension in extensions %}' +
    '{% assign ext_file_name = extension.path | default: "" | split: "/" | last | replace: ".md", "" %}' +
    '{% assign ext_slug = ext_file_name | slugify %}' +
    '{% if ext_slug == "" %}{% assign ext_slug = extension.name | default: "extension" | slugify %}{% endif %}' +
    '{% assign ext_key = ext_slug | append: "-1-" | append: forloop.index %}' +
    '<div class="extensionCard">{% include extensions/card.html modal_key=ext_key %}{% include extensions/modal.html modal_key=ext_key %}</div>' +
    '{% endfor %}';

  const rubyProgram = `
    require "json"
    require "jekyll"
    require "nokogiri"

    payload = JSON.parse(STDIN.read)
    config = Jekyll.configuration("source" => payload["root"], "quiet" => true)
    site = Jekyll::Site.new(config)
    site.reset

    tpl = site.liquid_renderer.file("extensions-combined.html").parse(payload["combinedTpl"])
    rendered = tpl.render!(
      site.site_payload.merge("extensions" => payload["extensions"]),
      :registers => { :site => site },
      :strict_filters => true
    )
    doc = Nokogiri::HTML5.fragment(rendered)

    cards = doc.css(".extensionCard > .card.link")
    triggers = cards.css("button.extension-card-trigger")
    card_headings = cards.css("h4.pattern-name")
    headings_inside_buttons = doc.css("button h4, [role='button'] h4").length
    modals = doc.css(".extensionCard > .modal-window")
    all_ids = doc.css("[id]").map { |n| n["id"] }
    close_buttons = modals.css("button.modal-close")
    nested_a_btn = doc.css("a button").length
    target_blank = modals.css('a[target="_blank"]')

    puts JSON.generate(
      count: payload["extensions"].length,
      cardCount: cards.length,
      triggerCount: triggers.length,
      headingCount: card_headings.length,
      headingsInsideButtons: headings_inside_buttons,
      cardsArePlainContainers: cards.none? { |c| c.has_attribute?("role") || c.has_attribute?("tabindex") || c.has_attribute?("data-modal-id") },
      modalCount: modals.length,
      totalIdCount: all_ids.length,
      uniqueIdCount: all_ids.uniq.length,
      emptyIdCount: all_ids.count(&:empty?),
      triggersAccessible: triggers.length == payload["extensions"].length && triggers.all? { |t| t["type"] == "button" && t["aria-haspopup"] == "dialog" && t["aria-expanded"] == "false" && !t["aria-label"].to_s.empty? },
      triggerIdsMatch: triggers.map { |t| t["data-modal-id"] } == modals.map { |m| m["id"] } && triggers.map { |t| t["aria-controls"] } == modals.map { |m| m["id"] },
      cardImgsHaveLogoAttrs: cards.css("img.extension-image").all? { |img| !img["data-logo-for-light"].to_s.empty? && !img["data-logo-for-dark"].to_s.empty? },
      modalsAccessible: modals.all? { |m| m["role"] == "dialog" && m["aria-modal"] == "true" && m["aria-hidden"] == "true" && m.has_attribute?("inert") && !m.at_css("#" + m["aria-labelledby"].to_s).nil? },
      closeButtonsValid: close_buttons.length == modals.length && close_buttons.all? { |b| b["type"] == "button" && !b["aria-label"].to_s.empty? },
      nestedAnchorButtons: nested_a_btn,
      missingRelNoopener: target_blank.count { |a| rels = a["rel"].to_s.split; !(rels.include?("noopener") && rels.include?("noreferrer")) }
    )
  `;

  const result = spawnSync(
    'ruby',
    ['-e', rubyProgram],
    {
      cwd: root,
      env: rubyEnv,
      input: JSON.stringify({
        root,
        combinedTpl: combinedIncludeTpl,
        extensions: [...extensions, { ...extensions[0], path: 'collections/_extensions/meshery_catalog.md' }],
      }),
      encoding: 'utf8',
    }
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout.trim());

  assert.equal(parsed.cardCount, parsed.count);
  assert.equal(parsed.triggerCount, parsed.count);
  assert.equal(parsed.headingCount, parsed.count);
  assert.equal(parsed.headingsInsideButtons, 0);
  assert.equal(parsed.cardsArePlainContainers, true);
  assert.equal(parsed.modalCount, parsed.count);
  assert.equal(parsed.uniqueIdCount, parsed.totalIdCount);
  assert.equal(parsed.emptyIdCount, 0);
  assert.equal(parsed.triggersAccessible, true);
  assert.equal(parsed.triggerIdsMatch, true);
  assert.equal(parsed.cardImgsHaveLogoAttrs, true);
  assert.equal(parsed.modalsAccessible, true);
  assert.equal(parsed.closeButtonsValid, true);
  assert.equal(parsed.nestedAnchorButtons, 0);
  assert.equal(parsed.missingRelNoopener, 0);
});

test('extensions page has no .pattern containers requiring row-reverse alternation', () => {
  const exactPatternClass = /\bclass\s*=\s*(?:"(?:[^"]*\s)?pattern(?:\s|")|'(?:[^']*\s)?pattern(?:\s|'))/;
  for (const parts of [
    ['collections', '_pages', 'extensions.html'],
    ['_includes', 'extensions', 'card.html'],
    ['_includes', 'extensions', 'modal.html'],
  ]) {
    const content = read(...parts);
    assert.doesNotMatch(content, exactPatternClass);
  }
});

test('related-extensions renders peer extension in same category without self-contradiction', () => {
  const relatedTpl = read('_includes', 'extensions', 'related-extensions.html');
  const current = {
    name: 'Kanvas',
    type: 'Collaboration',
    extensionId: '2d54f372-10e5-4c4e-8d23-b9c35c68ce98',
    url: '/extensions/kanvas',
    colorImage: '/assets/images/kanvas-icon-color.svg',
  };
  const peerWithSamePlaceholderId = {
    name: 'Snapshot <script>',
    type: 'Collaboration',
    extensionId: '2d54f372-10e5-4c4e-8d23-b9c35c68ce98',
    url: '/extensions/snapshot',
    colorImage: '/assets/images/snapshot.svg',
  };
  const html = liquid.parseAndRenderSync(relatedTpl, {
    extension: current,
    site: { baseurl: '', extensions: [current, peerWithSamePlaceholderId] },
  });

  assert.match(html, /href="\/extensions\/snapshot"/);
  assert.match(html, /Snapshot &lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /href="\/extensions\/kanvas"/);

  const untyped = { name: 'Untyped One', url: '/extensions/untyped-one' };
  const untypedPeer = { name: 'Untyped Two', url: '/extensions/untyped-two' };
  const emptyTyped = { name: 'Empty One', type: '', url: '/extensions/empty-one' };
  const emptyTypedPeer = { name: 'Empty Two', type: '   ', url: '/extensions/empty-two' };

  assert.equal(
    liquid
      .parseAndRenderSync(relatedTpl, {
        extension: untyped,
        site: { baseurl: '', extensions: [untyped, untypedPeer, current] },
      })
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim(),
    ''
  );
  assert.equal(
    liquid
      .parseAndRenderSync(relatedTpl, {
        extension: emptyTyped,
        site: { baseurl: '', extensions: [emptyTyped, emptyTypedPeer, current] },
      })
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim(),
    ''
  );
});

test('extensions card-modal script supports Enter/Space, Tab focus trap, Escape/backdrop close, and preserves window.onclick', () => {
  const cardModalHtml = read('_includes', 'extensions', 'card-modal.html');
  const scriptMatch = cardModalHtml.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'extensions card-modal script should exist');

  const dom = createExtensionsDom();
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
  vm.runInNewContext(scriptMatch[1], sandbox);
  vm.runInNewContext(scriptMatch[1], sandbox);

  assert.equal(dom.window.onclick, existingOnClick);
  dom.window.onclick();
  assert.equal(existingClicks, 1);

  // Non-activation key does nothing
  const aKey = dom.alpha.trigger.dispatchLocal('keydown', { key: 'a' });
  assert.equal(aKey.preventDefaultCalled, false);
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'true');

  // Enter activates card trigger and moves focus to modal close button
  const enterEvt = dom.alpha.trigger.dispatchLocal('keydown', { key: 'Enter' });
  assert.equal(enterEvt.preventDefaultCalled, true);
  assert.equal(dom.alpha.modal.style.visibility, 'visible');
  assert.equal(dom.alpha.modal.classList.contains('is-open'), true);
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.alpha.modal.hasAttribute('inert'), false);
  assert.equal(dom.alpha.trigger.getAttribute('aria-expanded'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.activeElement, dom.alpha.closeBtn);

  // Shift+Tab from first element wraps to last; Tab from last wraps to first
  const wrapBack = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(wrapBack.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.alpha.visitLink);

  const wrapForward = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(wrapForward.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.alpha.closeBtn);

  // Clicking unrelated element leaves modal open
  dom.dispatch('window', 'click', { target: dom.outside });
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'false');

  // Escape closes modal, restores trigger state and focus
  const escEvt = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(escEvt.preventDefaultCalled, true);
  assert.equal(dom.alpha.modal.style.visibility, 'hidden');
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.alpha.modal.hasAttribute('inert'), true);
  assert.equal(dom.alpha.trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.alpha.trigger);

  // Space opens beta modal, backdrop click closes only beta modal
  const spaceEvt = dom.beta.trigger.dispatchLocal('keydown', { key: ' ' });
  assert.equal(spaceEvt.preventDefaultCalled, true);
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'false');
  dom.dispatch('window', 'click', { target: dom.alpha.modal });
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'false');
  dom.dispatch('window', 'click', { target: dom.beta.modal });
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.activeElement, dom.beta.trigger);

  assert.equal(dom.window.onclick, existingOnClick);
});

test('image preview closes on first Escape, keeps extension modal open, and preserves modal-open scroll lock', () => {
  const cardModalHtml = read('_includes', 'extensions', 'card-modal.html');
  const thumbSource = read('assets', 'js', 'thumbnail-clickable.js');
  const scriptMatch = cardModalHtml.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'extensions card-modal script should exist');

  const dom = createExtensionsDom();
  const sandbox = {
    window: dom.window,
    document: dom.document,
    WeakMap,
    URL,
    module: { exports: {} },
    exports: {},
  };

  vm.runInNewContext(scriptMatch[1], sandbox);
  vm.runInNewContext(thumbSource, sandbox);

  const toggleFullScreenImage = sandbox.module.exports.toggleFullScreenImage;

  // Open extension modal (applies body.modal-open scroll lock without inline overflow)
  dom.alpha.trigger.click();
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.body.style.overflow, undefined);

  // Open image preview inside extension modal
  toggleFullScreenImage('/assets/images/color.svg', 'extension');
  assert.equal(dom.document.body.style.overflow, 'hidden');
  const preview = dom.document.querySelector('[data-fullscreen-image="true"]');
  assert.ok(preview);
  assert.equal(preview.getAttribute('role'), 'dialog');
  assert.equal(preview.getAttribute('aria-modal'), 'true');
  assert.equal(dom.document.activeElement, preview);
  assert.equal(dom.alpha.modal.hasAttribute('inert'), true);
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'true');

  // Tab while preview is open stays on the preview overlay and does not cycle covered modal controls
  const tabWhilePreview = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(tabWhilePreview.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, preview);

  // First Escape closes only the image preview; extension modal stays open, unsuspended, and keeps modal-open lock
  dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(dom.document.querySelector('[data-fullscreen-image="true"]'), null);
  assert.equal(dom.alpha.modal.hasAttribute('inert'), false);
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.body.style.overflow, '');
  assert.equal(dom.document.activeElement, dom.alpha.closeBtn);

  // Second Escape closes the extension modal and restores trigger focus
  dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(dom.alpha.modal.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.alpha.trigger);

  // Clicking preview overlay while extension modal is open also restores modal and preserves modal-open lock
  dom.beta.trigger.click();
  toggleFullScreenImage('/assets/images/color.svg', 'extension');
  const overlay = dom.document.querySelector('[data-fullscreen-image="true"]');
  assert.ok(overlay);
  assert.equal(dom.beta.modal.hasAttribute('inert'), true);
  overlay.click();
  assert.equal(dom.document.querySelector('[data-fullscreen-image="true"]'), null);
  assert.equal(dom.beta.modal.hasAttribute('inert'), false);
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.body.style.overflow, '');
  assert.equal(dom.document.activeElement, dom.beta.closeBtn);

  // Enter dismisses the preview overlay without closing the extension modal behind it
  toggleFullScreenImage('/assets/images/color.svg', 'extension');
  const enterPreview = dom.document.querySelector('[data-fullscreen-image="true"]');
  assert.ok(enterPreview);
  const enterEvt = dom.dispatch('document', 'keydown', { key: 'Enter' });
  assert.equal(enterEvt.preventDefaultCalled, true);
  assert.equal(dom.document.querySelector('[data-fullscreen-image="true"]'), null);
  assert.equal(dom.beta.modal.hasAttribute('inert'), false);
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.activeElement, dom.beta.closeBtn);

  // Space dismisses the preview overlay without closing the extension modal behind it
  toggleFullScreenImage('/assets/images/color.svg', 'extension');
  const spacePreview = dom.document.querySelector('[data-fullscreen-image="true"]');
  assert.ok(spacePreview);
  const spaceEvt = dom.dispatch('document', 'keydown', { key: ' ' });
  assert.equal(spaceEvt.preventDefaultCalled, true);
  assert.equal(dom.document.querySelector('[data-fullscreen-image="true"]'), null);
  assert.equal(dom.beta.modal.hasAttribute('inert'), false);
  assert.equal(dom.beta.modal.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.activeElement, dom.beta.closeBtn);
});

test('extensions search matches every word in any order', () => {
  const page = read('collections', '_pages', 'extensions.html');
  const match = page.match(/function applyExtensionFilters\(\) \{[\s\S]*?\n {2}\}/);
  assert.ok(match, 'applyExtensionFilters not found in extensions.html');
  const [source] = match;
  const names = ['Istio', 'Kanvas', 'Helm Plugin for Kanvas Snapshot'];

  const search = (value) => {
    const cards = names.map((name) => ({ name, style: {}, getAttribute: () => name }));
    const section = { style: {}, getAttribute: () => 'All', querySelectorAll: () => cards };
    const notFound = { style: {} };
    vm.runInNewContext(`${source}; applyExtensionFilters();`, {
      searchInput: { value },
      categoryCheckboxes: [],
      categorySections: [section],
      notFound,
    });
    return {
      visible: cards.filter((card) => card.style.display === 'block').map((card) => card.name),
      notFound: notFound.style.display === 'block',
    };
  };

  for (const text of ['kanvas', 'kanvas ', '  Kanvas']) {
    assert.deepEqual(search(text), { visible: ['Kanvas', 'Helm Plugin for Kanvas Snapshot'], notFound: false });
  }
  for (const text of ['kanvas snap', 'helm kanvas', 'Kanvas   HELM']) {
    assert.deepEqual(search(text).visible, ['Helm Plugin for Kanvas Snapshot']);
  }
  // Every word is needed, and only spaces is the same as no text
  assert.deepEqual(search('kanvas istio'), { visible: [], notFound: true });
  assert.deepEqual(search('   ').visible, names);
  assert.deepEqual(search('unknown'), { visible: [], notFound: true });
});

// The filters and models pages share the toolbar, and their search runs in showFilterCards()
test('filters and models search matches every word in any order', () => {
  const filterInclude = read('_includes', 'patterns-filter.html');
  const normalizeMatch = filterInclude.match(/const normalizeKey = [^\n]+;/);
  assert.ok(normalizeMatch, 'normalizeKey not found in patterns-filter.html');
  const fnMatch = filterInclude.match(/function showFilterCards\(\) \{[\s\S]*?(?=\nwindow\.applyCatalogFilters = showFilterCards;)/);
  assert.ok(fnMatch, 'showFilterCards not found in patterns-filter.html');
  const technologiesMatch = filterInclude.match(/function getTechnologies\(card\) \{[\s\S]*?\n  \}/);
  assert.ok(technologiesMatch, 'getTechnologies not found in patterns-filter.html');
  const source = `${normalizeMatch[0]}\n${technologiesMatch[0]}\n${fnMatch[0]}`;
  const models = {
    'AWS EC2': 'Provisioning',
    'cert-manager': 'Security & Compliance',
    'Percona Operator for MongoDB': 'Database',
    'Percona Operator for MySQL': 'Database',
  };
  const names = Object.keys(models);

  const search = (value) => {
    const cards = names.map((name) => ({
      name,
      style: {},
      getAttribute: (attr) => (attr === 'filter' ? name : attr === 'type' ? models[name] : null),
    }));
    const pagination = { style: {} };
    const pageInfo = { style: {}, textContent: '' };
    const prevButton = { parentElement: { querySelector: () => pageInfo } };
    const elements = {
      search: { value },
      'not-found': { style: {} },
      'catalog-filter-toggle-label': { textContent: '' },
      'models-prev': prevButton,
      'models-next': {},
    };
    vm.runInNewContext(`${source}\nshowFilterCards();`, {
      globalTechnologyList: [],
      globalCategoryList: [],
      document: {
        getElementById: (id) => elements[id] ?? null,
        querySelector: (sel) => (sel === '.pagination' ? pagination : null),
        querySelectorAll: (sel) => (sel === '.patternCard' ? cards : []),
      },
    });
    return {
      visible: cards.filter((card) => card.style.display === 'block').map((card) => card.name),
      notFound: elements['not-found'].style.display === 'block',
    };
  };

  for (const text of ['percona', 'percona ', '  Percona', 'percona oper']) {
    assert.deepEqual(search(text), { visible: names.slice(2), notFound: false });
  }
  for (const text of ['percona mongodb', 'MongoDB   percona']) {
    assert.deepEqual(search(text).visible, ['Percona Operator for MongoDB']);
  }
  // Spaces and hyphens inside a name are still optional
  for (const text of ['aws ec2', 'ec2 aws', 'aws-ec2', 'awsec2']) {
    assert.deepEqual(search(text).visible, ['AWS EC2']);
  }
  for (const text of ['cert manager', 'cert-manager', 'certmanager']) {
    assert.deepEqual(search(text).visible, ['cert-manager']);
  }
  // Words can match the name and the category, and every word is needed
  assert.deepEqual(search('mysql database').visible, ['Percona Operator for MySQL']);
  assert.deepEqual(search('percona ec2'), { visible: [], notFound: true });
  assert.deepEqual(search('   ').visible, names);
  assert.deepEqual(search('unknown'), { visible: [], notFound: true });
});

test('the sort menu and search box have accessible names', () => {
  const html = read('_includes', 'view-all.html');
  assert.match(html, /<select id="sort"[^>]* aria-label="[^"]+"/);
  assert.match(html, /<input[^>]* id="search"[^>]* aria-label="[^"]+"/);
});
