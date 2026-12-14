'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { Liquid } = require('liquidjs');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const includesDir = path.join(repoRoot, '_includes');
const customModalPath = path.join(includesDir, 'custom-modal.html');
const customModalTemplate = fs.readFileSync(customModalPath, 'utf8');

const engine = new Liquid({
  root: includesDir,
  extname: '.html',
  strictFilters: true,
  jekyllInclude: true,
});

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

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...names) => names.forEach((n) => set.add(n)),
    remove: (...names) => names.forEach((n) => set.delete(n)),
    contains: (name) => set.has(name),
  };
}

function createInteractiveDom() {
  const listeners = { window: {}, document: {} };
  const body = { classList: createClassList() };
  let activeElement = body;

  function makeElement(id, opts = {}) {
    const attrs = { ...(opts.attrs || {}) };
    const el = {
      id,
      style: { ...(opts.style || {}) },
      dataset: { ...(opts.dataset || {}) },
      classList: createClassList(opts.classes || []),
      _children: [],
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null;
      },
      setAttribute(name, value) {
        attrs[name] = String(value);
      },
      focus() {
        el.focusCount += 1;
        activeElement = el;
      },
      focusCount: 0,
      querySelector(selector) {
        return selector === '.close-modal' ? opts.closeButton || null : null;
      },
      querySelectorAll(selector) {
        return selector.includes('a[href]') ? opts.focusable || [] : [];
      },
      contains(target) {
        return target === el || (opts.focusable || []).includes(target);
      },
    };
    return el;
  }

  const triggerModel = makeElement('trigger-Model', {
    dataset: { customModalTrigger: 'Model' },
  });
  const closeModel = makeElement('close-Model', {
    classes: ['close-modal'],
    dataset: { customModalClose: 'Model' },
  });
  const midLinkModel = makeElement('midLink-Model');
  const linkModel = makeElement('link-Model');
  const modalModel = makeElement('customModal-Model', {
    classes: ['modal', 'custom-modal'],
    dataset: { customModal: 'Model' },
    attrs: { 'aria-hidden': 'true' },
    closeButton: closeModel,
    focusable: [closeModel, midLinkModel, linkModel],
  });
  const outsideLink = makeElement('outside-link');

  const triggerDesign = makeElement('trigger-Design', {
    dataset: { customModalTrigger: 'Design' },
  });
  const closeDesign = makeElement('close-Design', {
    classes: ['close-modal'],
    dataset: { customModalClose: 'Design' },
  });
  const modalDesign = makeElement('customModal-Design', {
    classes: ['modal', 'custom-modal'],
    dataset: { customModal: 'Design' },
    attrs: { 'aria-hidden': 'true' },
    closeButton: closeDesign,
    focusable: [closeDesign],
  });

  const helpModal = makeElement('myModal', {
    classes: ['modal', 'help-modal'],
  });

  const elementsById = {
    'customModal-Model': modalModel,
    'customModal-Design': modalDesign,
    myModal: helpModal,
  };

  const doc = {
    body,
    get activeElement() {
      return activeElement;
    },
    set activeElement(node) {
      activeElement = node;
    },
    getElementById(id) {
      return elementsById[id] || null;
    },
    querySelectorAll(selector) {
      if (selector === '.custom-modal') return [modalModel, modalDesign];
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
    triggerModel,
    closeModel,
    midLinkModel,
    linkModel,
    modalModel,
    outsideLink,
    triggerDesign,
    closeDesign,
    modalDesign,
    helpModal,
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

function renderCustomModal(type) {
  return engine.parseAndRenderSync(customModalTemplate, {
    include: { type },
    site: { baseurl: '' },
  });
}

test('custom-modal script opens via Enter/Space, closes on Escape/backdrop, traps Tab focus, and preserves window.onclick', () => {
  const html = renderCustomModal('Model');
  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'custom-modal script block should exist');

  const dom = createInteractiveDom();
  let existingClicks = 0;
  const existingOnClick = () => {
    existingClicks += 1;
  };
  dom.window.onclick = existingOnClick;

  const sandbox = {
    window: dom.window,
    document: dom.document,
  };
  vm.runInNewContext(scriptMatch[1], sandbox);
  // Running a second include script on the same page should not duplicate listeners or overwrite handlers
  vm.runInNewContext(scriptMatch[1], sandbox);

  // Pre-existing window.onclick must remain intact and callable
  assert.equal(dom.window.onclick, existingOnClick);
  dom.window.onclick();
  assert.equal(existingClicks, 1);

  // Non-activation keys on trigger must not open the modal
  const ignoredKeyEvent = {
    key: 'a',
    preventDefaultCalled: false,
    preventDefault() {
      this.preventDefaultCalled = true;
    },
  };
  dom.window.handleCustomModalTriggerKeydown(ignoredKeyEvent, 'Model', dom.triggerModel);
  assert.equal(ignoredKeyEvent.preventDefaultCalled, false);
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);

  // Pressing Enter opens the modal, sets aria-hidden=false, locks body scroll, and focuses close button
  const enterEvent = {
    key: 'Enter',
    preventDefaultCalled: false,
    preventDefault() {
      this.preventDefaultCalled = true;
    },
  };
  dom.window.handleCustomModalTriggerKeydown(enterEvent, 'Model', dom.triggerModel);
  assert.equal(enterEvent.preventDefaultCalled, true);
  assert.equal(dom.modalModel.style.display, 'block');
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'false');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  assert.equal(dom.document.activeElement, dom.closeModel);

  // Tab inside intermediate modal elements proceeds naturally without trapping
  dom.document.activeElement = dom.midLinkModel;
  const insideTab = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(insideTab.preventDefaultCalled, false);

  // If focus slips outside the open modal (e.g. body or page behind dialog), Tab pulls focus to first element
  dom.document.activeElement = dom.document.body;
  const pullToFirst = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(pullToFirst.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.closeModel);

  // If focus is on an external page element while modal is open, Shift+Tab pulls focus to last element
  dom.document.activeElement = dom.outsideLink;
  const pullToLast = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(pullToLast.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.linkModel);

  // Tab from the last focusable item inside the modal wraps to the close button
  dom.document.activeElement = dom.linkModel;
  const wrapForward = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(wrapForward.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.closeModel);

  // Shift+Tab from the close button wraps back to the last focusable item
  const wrapBackward = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: true });
  assert.equal(wrapBackward.preventDefaultCalled, true);
  assert.equal(dom.document.activeElement, dom.linkModel);

  // Visibility (display === 'block') is the single source of truth for open state:
  // a hidden modal with stale aria-hidden="false" must not capture Escape or Tab.
  dom.modalModel.style.display = 'none';
  dom.document.activeElement = dom.document.body;
  const hiddenTab = dom.dispatch('document', 'keydown', { key: 'Tab', shiftKey: false });
  assert.equal(hiddenTab.preventDefaultCalled, false);
  const hiddenEscape = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(hiddenEscape.preventDefaultCalled, false);
  dom.modalModel.style.display = 'block';
  dom.document.activeElement = dom.closeModel;

  // Escape closes the open modal and restores focus to the trigger card
  const escapeEvent = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(escapeEvent.preventDefaultCalled, true);
  assert.equal(dom.modalModel.style.display, 'none');
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.triggerModel);

  // Spacebar opens the modal cleanly as well
  const spaceEvent = {
    key: ' ',
    preventDefaultCalled: false,
    preventDefault() {
      this.preventDefaultCalled = true;
    },
  };
  dom.window.handleCustomModalTriggerKeydown(spaceEvent, 'Model', dom.triggerModel);
  assert.equal(spaceEvent.preventDefaultCalled, true);
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'false');

  // Clicking an unrelated modal (.help-modal) does not close the open custom modal
  dom.dispatch('window', 'click', { target: dom.helpModal });
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'false');

  // Clicking the custom-modal backdrop closes the modal and restores focus
  dom.dispatch('window', 'click', { target: dom.modalModel });
  assert.equal(dom.modalModel.style.display, 'none');
  assert.equal(dom.modalModel.getAttribute('aria-hidden'), 'true');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);
  assert.equal(dom.document.activeElement, dom.triggerModel);

  // With two modals open, closing one keeps modal-open until the second closes
  dom.window.openCustomModal('Model', dom.triggerModel);
  dom.window.openCustomModal('Design', dom.triggerDesign);
  dom.window.closeCustomModal('Model');
  assert.equal(dom.document.body.classList.contains('modal-open'), true);
  dom.window.closeCustomModal('Design');
  assert.equal(dom.document.body.classList.contains('modal-open'), false);

  // Calling handlers for nonexistent modals or when closed must be safe no-ops
  dom.window.openCustomModal('Missing', dom.triggerModel);
  dom.window.closeCustomModal('Missing');
  dom.window.handleCustomModalTriggerKeydown(null, 'Model', dom.triggerModel);
  const idleEscape = dom.dispatch('document', 'keydown', { key: 'Escape' });
  assert.equal(idleEscape.preventDefaultCalled, false);

  assert.equal(dom.window.onclick, existingOnClick);
});

test('custom-modal renders valid ARIA controls, cleaned docs links, and code tags via LiquidJS', () => {
  const modelHtml = renderCustomModal('Model');
  assert.match(modelHtml, /<div[^>]*class="card link"[^>]*role="button"[^>]*aria-label="Publish Your Own Model"[^>]*tabindex="0"[^>]*aria-haspopup="dialog"[^>]*aria-controls="customModal-Model"/);
  assert.match(modelHtml, /<img[^>]*class="pattern-image"[^>]*alt=""/);
  assert.match(modelHtml, /<button[^>]*type="button"[^>]*class="close-modal"[^>]*aria-label="Close Publish Your Own Model modal"/);
  assert.doesNotMatch(modelHtml, /<span[^>]*class="close-modal"/);
  assert.doesNotMatch(modelHtml, /window\.onclick\s*=/);
  assert.doesNotMatch(modelHtml, /#create-models/);
  assert.match(modelHtml, /href="https:\/\/docs\.meshery\.io\/guides\/configuration-management\/creating-models"/);

  const designHtml = renderCustomModal('Design');
  assert.doesNotMatch(designHtml, /#to-create-a-design-pattern-using-meshery-ui/);
  assert.match(designHtml, /#to-publish-a-design-to-catalog-using-meshery-ui/);
  assert.match(designHtml, /<code>mesheryctl design<\/code>/);
  assert.doesNotMatch(designHtml, /`mesheryctl design`/);

  const escapedHtml = renderCustomModal('Model"><script>');
  assert.doesNotMatch(escapedHtml, /<h2[^>]*>Publish Your Own Model"><script><\/h2>/);
  assert.match(escapedHtml, /id="customModal-Model(?:&quot;|&#34;)&gt;&lt;script&gt;"/);
});

test('custom-modal renders accessible DOM controls, valid docs anchors, and proper code markup in Jekyll HTML5', { skip: !hasJekyllAndNokogiri }, () => {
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

        config = Jekyll.configuration("source" => ${JSON.stringify(repoRoot)}, "quiet" => true)
        site = Jekyll::Site.new(config)
        site.reset

        src = File.read(${JSON.stringify(customModalPath)}, encoding: "UTF-8")
        tpl = site.liquid_renderer.file("custom-modal.html").parse(src)

        out = {}
        %w[Model Design].each do |kind|
          rendered = tpl.render!(
            site.site_payload.merge("include" => { "type" => kind }),
            :registers => { :site => site },
            :strict_filters => true
          )
          frag = Nokogiri::HTML5.fragment(rendered)

          trigger = frag.at_css("[data-custom-modal-trigger]")
          trigger_img = trigger&.at_css("img.pattern-image")
          dialog = frag.at_css("#customModal-#{kind}")
          close_btn = frag.at_css("button.close-modal")
          title = frag.at_css("#customModalTitle-#{kind}")
          target_blank_links = frag.css('a[target="_blank"]')
          codes = frag.css(".custom-modal-body code").map(&:text)
          hrefs = frag.css(".custom-modal-body a[href]").map { |a| a["href"] }
          body_text = frag.at_css(".custom-modal-body")&.text.to_s

          out[kind] = {
            triggerTag: trigger&.name,
            triggerRole: trigger&.[]("role"),
            triggerAriaLabel: trigger&.[]("aria-label"),
            triggerImgAlt: trigger_img&.[]("alt"),
            triggerTabindex: trigger&.[]("tabindex"),
            triggerHasPopup: trigger&.[]("aria-haspopup"),
            triggerControls: trigger&.[]("aria-controls"),
            dialogRole: dialog&.[]("role"),
            dialogAriaModal: dialog&.[]("aria-modal"),
            dialogAriaLabelledby: dialog&.[]("aria-labelledby"),
            dialogAriaHidden: dialog&.[]("aria-hidden"),
            titleExists: !title.nil?,
            closeSpanCount: frag.css("span.close-modal").length,
            closeBtnType: close_btn&.[]("type"),
            closeBtnAriaLabel: close_btn&.[]("aria-label"),
            invalidUlChildDd: frag.css("ul > dd").length,
            missingRelNoopener: target_blank_links.count { |a|
              rels = a["rel"].to_s.split
              !(rels.include?("noopener") && rels.include?("noreferrer"))
            },
            codes: codes,
            hrefs: hrefs,
            hasLiteralBacktick: body_text.include?("\`")
          }
        end

        puts JSON.generate(out)
      `,
      encoding: 'utf8',
    }
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  const parsed = JSON.parse(result.stdout.trim());

  for (const kind of ['Model', 'Design']) {
    const entry = parsed[kind];
    assert.equal(entry.triggerTag, 'div');
    assert.equal(entry.triggerRole, 'button');
    assert.equal(entry.triggerAriaLabel, `Publish Your Own ${kind}`);
    assert.equal(entry.triggerImgAlt, '');
    assert.equal(entry.triggerTabindex, '0');
    assert.equal(entry.triggerHasPopup, 'dialog');
    assert.equal(entry.triggerControls, `customModal-${kind}`);
    assert.equal(entry.dialogRole, 'dialog');
    assert.equal(entry.dialogAriaModal, 'true');
    assert.equal(entry.dialogAriaLabelledby, `customModalTitle-${kind}`);
    assert.equal(entry.dialogAriaHidden, 'true');
    assert.equal(entry.titleExists, true);
    assert.equal(entry.closeSpanCount, 0);
    assert.equal(entry.closeBtnType, 'button');
    assert.ok(entry.closeBtnAriaLabel && entry.closeBtnAriaLabel.includes(kind));
    assert.equal(entry.invalidUlChildDd, 0);
    assert.equal(entry.missingRelNoopener, 0);
    assert.equal(entry.hasLiteralBacktick, false);
  }

  // Model docs links must target creating-models without the missing #create-models fragment
  assert.ok(
    parsed.Model.hrefs.includes('https://docs.meshery.io/guides/configuration-management/creating-models')
  );
  assert.equal(
    parsed.Model.hrefs.some((href) => href.includes('#create-models')),
    false
  );

  // Design UI link must target the renamed anchor and CLI command must be in <code>
  assert.ok(
    parsed.Design.hrefs.includes(
      'https://docs.meshery.io/concepts/architecture/catalog#to-publish-a-design-to-catalog-using-meshery-ui'
    )
  );
  assert.equal(
    parsed.Design.hrefs.some((href) => href.includes('#to-create-a-design-pattern-using-meshery-ui')),
    false
  );
  assert.ok(parsed.Design.codes.includes('mesheryctl design'));
});
