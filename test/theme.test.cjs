'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const headerHtml = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'header.html'),
  'utf8'
);
const footerHtml = fs.readFileSync(
  path.join(__dirname, '..', '_includes', 'footer.html'),
  'utf8'
);

const headerScript = headerHtml.match(/<script>\s*(window\.siteBaseUrl[\s\S]*?)<\/script>/)[1];
const footerScript = footerHtml.match(/<script type="text\/javascript">\s*(const toggleBtn[\s\S]*?)<\/script>/)[1];

function createEnvironment({ initialStorage = {}, prefersLight = false, storageThrows = false } = {}) {
  const storage = { ...initialStorage };
  const storageWrites = [];
  const docListeners = {};
  const winListeners = {};
  const mediaListeners = [];
  const emittedEvents = [];

  const bodyClasses = new Set(['dark-mode']);
  const body = {
    classList: {
      contains(name) { return bodyClasses.has(name); },
      toggle(name, force) {
        const shouldAdd = force === undefined ? !bodyClasses.has(name) : Boolean(force);
        if (shouldAdd) bodyClasses.add(name);
        else bodyClasses.delete(name);
        return shouldAdd;
      },
    },
  };

  const toggleBtn = {
    onclick: null,
    dataset: { logoForDark: '/moon.png', logoForLight: '/sun.png' },
    src: '/moon.png',
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = String(value); },
  };
  const brandLogo = {
    dataset: { logoForDark: '/logo-dark.png', logoForLight: '/logo-light.png' },
    src: '/logo-dark.png',
  };

  const localStorage = {
    getItem(key) {
      if (storageThrows) throw new Error('storage blocked');
      return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null;
    },
    setItem(key, value) {
      if (storageThrows) throw new Error('storage blocked');
      storage[key] = String(value);
      storageWrites.push([key, String(value)]);
    },
    removeItem(key) {
      delete storage[key];
    },
    clear() {
      for (const key of Object.keys(storage)) delete storage[key];
    },
  };

  const mediaQuery = {
    matches: prefersLight,
    addEventListener(type, fn) {
      if (type === 'change') mediaListeners.push(fn);
    },
  };

  const document = {
    body,
    documentElement: { classList: { add() {} } },
    getElementById(id) {
      return id === 'mode-toggle-btn' ? toggleBtn : null;
    },
    querySelector() {
      return null;
    },
    querySelectorAll(selector) {
      return selector.includes('logo-dark-light') ? [brandLogo, toggleBtn] : [];
    },
    addEventListener(type, fn) {
      (docListeners[type] ||= []).push(fn);
    },
    dispatchEvent(event) {
      emittedEvents.push(event);
    },
  };

  const window = {
    matchMedia(query) {
      assert.equal(query, '(prefers-color-scheme: light)');
      return mediaQuery;
    },
    addEventListener(type, fn) {
      (winListeners[type] ||= []).push(fn);
    },
  };

  class CustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
      this.bubbles = init.bubbles;
    }
  }

  const context = {
    CustomEvent,
    document,
    localStorage,
    setTimeout,
    window,
  };

  vm.runInNewContext(headerScript, context);
  vm.runInNewContext(footerScript, context);

  return {
    body,
    brandLogo,
    emittedEvents,
    localStorage,
    mediaQuery,
    storage,
    storageWrites,
    toggleBtn,
    triggerDomReady() {
      (docListeners.DOMContentLoaded || []).forEach((fn) => fn());
    },
    triggerSystemChange(nextPrefersLight) {
      mediaQuery.matches = nextPrefersLight;
      mediaListeners.forEach((fn) => fn({ matches: nextPrefersLight }));
    },
    triggerStorage(key) {
      (winListeners.storage || []).forEach((fn) => fn({ key }));
    },
  };
}

test('uses system light preference when no mode is saved without writing localStorage', () => {
  const env = createEnvironment({ prefersLight: true });

  assert.equal(env.body.classList.contains('dark-mode'), false);
  assert.equal(env.brandLogo.src, '/logo-light.png');
  assert.equal(env.toggleBtn.src, '/sun.png');
  assert.deepEqual(env.storageWrites, []);

  env.triggerDomReady();
  const themeEvents = env.emittedEvents.filter((e) => e.type === 'themeChange');
  assert.equal(themeEvents.at(-1).detail.value, 'light-mode');
});

test('uses system dark preference when no mode is saved without writing localStorage', () => {
  const env = createEnvironment({ prefersLight: false });

  assert.equal(env.body.classList.contains('dark-mode'), true);
  assert.equal(env.brandLogo.src, '/logo-dark.png');
  assert.equal(env.toggleBtn.src, '/moon.png');
  assert.deepEqual(env.storageWrites, []);

  env.triggerDomReady();
  const themeEvents = env.emittedEvents.filter((e) => e.type === 'themeChange');
  assert.equal(themeEvents.at(-1).detail.value, 'dark-mode');
});

test('saved manual preference overrides system preference', () => {
  const envDark = createEnvironment({
    initialStorage: { mode: 'dark-mode' },
    prefersLight: true,
  });
  assert.equal(envDark.body.classList.contains('dark-mode'), true);

  const envLight = createEnvironment({
    initialStorage: { mode: 'light-mode' },
    prefersLight: false,
  });
  assert.equal(envLight.body.classList.contains('dark-mode'), false);
});

test('manual toggle persists mode, updates logos immediately, and emits themeChange', () => {
  const env = createEnvironment({ prefersLight: false });
  env.triggerDomReady();

  env.toggleBtn.onclick();

  assert.equal(env.body.classList.contains('dark-mode'), false);
  assert.equal(env.storage.mode, 'light-mode');
  assert.equal(env.brandLogo.src, '/logo-light.png');
  assert.equal(env.toggleBtn.src, '/sun.png');
  assert.equal(env.toggleBtn.attributes['aria-pressed'], 'false');
  assert.equal(env.emittedEvents.at(-1).detail.value, 'light-mode');

  env.toggleBtn.onclick();
  assert.equal(env.toggleBtn.attributes['aria-pressed'], 'true');
});

test('theme toggle has an accessible name and reports dark mode as pressed', () => {
  const button = headerHtml.match(/<button[^>]*id="mode-toggle-btn"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(button, 'mode toggle button not found');
  assert.match(button[0], /type="button"/);
  assert.match(button[0], /aria-label="Dark mode"/);
  assert.match(button[0], /aria-pressed="true"/);
  assert.match(button[1], /alt=""/);

  const savedLight = createEnvironment({ initialStorage: { mode: 'light-mode' } });
  savedLight.triggerDomReady();
  assert.equal(savedLight.toggleBtn.attributes['aria-pressed'], 'false');

  const systemLight = createEnvironment({ prefersLight: true });
  systemLight.triggerDomReady();
  assert.equal(systemLight.toggleBtn.attributes['aria-pressed'], 'false');
  assert.deepEqual(systemLight.storageWrites, []);
});

test('follows live system theme changes only when no explicit mode is saved', () => {
  const env = createEnvironment({ prefersLight: false });
  env.triggerSystemChange(true);
  assert.equal(env.body.classList.contains('dark-mode'), false);
  assert.deepEqual(env.storageWrites, []);

  env.toggleBtn.onclick(); // sets explicit dark-mode
  assert.equal(env.storage.mode, 'dark-mode');

  env.triggerSystemChange(false);
  env.triggerSystemChange(true);
  assert.equal(env.body.classList.contains('dark-mode'), true);
});

test('synchronizes theme across tabs via storage event without rewriting storage', () => {
  const env = createEnvironment({ prefersLight: false });
  env.triggerDomReady();
  const writesBefore = env.storageWrites.length;

  env.storage.mode = 'light-mode';
  env.triggerStorage('mode');

  assert.equal(env.body.classList.contains('dark-mode'), false);
  assert.equal(env.brandLogo.src, '/logo-light.png');
  assert.equal(env.toggleBtn.src, '/sun.png');
  assert.equal(env.emittedEvents.at(-1).detail.value, 'light-mode');
  assert.equal(env.storageWrites.length, writesBefore);

  // Unrelated storage keys do not trigger theme changes
  const eventCountBefore = env.emittedEvents.length;
  env.triggerStorage('other-key');
  assert.equal(env.emittedEvents.length, eventCountBefore);

  // Removing mode key in another tab falls back to system preference
  env.localStorage.removeItem('mode');
  env.mediaQuery.matches = false;
  env.triggerStorage('mode');
  assert.equal(env.body.classList.contains('dark-mode'), true);

  // Clearing storage falls back to system preference
  env.mediaQuery.matches = true;
  env.localStorage.clear();
  env.triggerStorage(null);
  assert.equal(env.body.classList.contains('dark-mode'), false);
});

test('falls back cleanly when localStorage throws', () => {
  const env = createEnvironment({ prefersLight: true, storageThrows: true });
  assert.equal(env.body.classList.contains('dark-mode'), false);

  env.toggleBtn.onclick();
  assert.equal(env.body.classList.contains('dark-mode'), true);
});

function parseTagAttributes(tag) {
  const attrs = new Map();
  const body = tag.replace(/^<\w+[ \t\n\f\r]*|[ \t\n\f\r]*\/?>$/g, '');
  const attrRegex = /([^ \t\n\f\r=/>]+)(?:[ \t\n\f\r]*=[ \t\n\f\r]*(?:"([^"]*)"|'([^']*)'|([^ \t\n\f\r"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(body)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    if (!attrs.has(name)) {
      attrs.set(name, value);
    }
  }
  return attrs;
}

test('header and homepage use logo-dark-light class instead of duplicate ids', () => {
  const homePageHtml = fs.readFileSync(
    path.join(__dirname, '..', '_includes', 'home-page.html'),
    'utf8'
  );

  const expectedImages = [
    [
      '_includes/header.html',
      headerHtml,
      [
        ['meshery-logo-text', ['logo-dark-light']],
        ['mode-toggle-icon-', ['nav-text', 'logo-dark-light']],
      ],
    ],
    [
      '_includes/home-page.html',
      homePageHtml,
      [
        ['Hewlett Packard logo', ['logo-dark-light']],
        ['SolarWinds logo', ['logo-dark-light']],
        ['Bootlabs logo', ['logo-dark-light']],
        ['RedHat logo', ['logo-dark-light']],
        ['Cloud Native Computing Foundation Logo', ['cncf-img', 'logo-dark-light']],
      ],
    ],
  ];

  for (const [name, html, checks] of expectedImages) {
    assert.doesNotMatch(
      html,
      /\bid[ \t\n\f\r]*=[ \t\n\f\r]*(?:["']logo-dark-light["']|logo-dark-light(?=[ \t\n\f\r/>]))/i,
      `${name} should not use id="logo-dark-light"`
    );

    const imgTags = html.match(/<img\b[^>]*>/gi) || [];
    for (const tag of imgTags) {
      const attrs = parseTagAttributes(tag);
      assert.notEqual(attrs.get('id'), 'logo-dark-light', `${name} <img> should not use id="logo-dark-light"`);
    }

    for (const [marker, requiredClasses] of checks) {
      const matchingTags = imgTags.filter((tag) => tag.includes(marker));
      assert.equal(matchingTags.length, 1, `${name} should contain one <img> matching ${marker}`);
      const attrs = parseTagAttributes(matchingTags[0]);
      const classAttr = attrs.get('class');
      assert.ok(classAttr !== undefined, `${name} <img> (${marker}) should have a class attribute`);
      const classes = classAttr.split(/[ \t\n\f\r]+/).filter(Boolean);
      for (const cls of requiredClasses) {
        assert.ok(classes.includes(cls), `${name} <img> (${marker}) should include class ${cls}`);
      }
    }
  }
});
