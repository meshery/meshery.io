'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const script = fs.readFileSync(
  path.join(__dirname, '..', 'js', 'community-popup.js'),
  'utf8'
);

function createStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
  };
}

const blockedStorage = {
  getItem() { throw new Error('storage blocked'); },
  setItem() { throw new Error('storage blocked'); },
};

// Runs the script as a fresh page load and returns the popups on the page.
function loadPage(localStorage) {
  const popups = [];

  function createClickTarget() {
    return {
      addEventListener(type, handler) {
        if (type === 'click') this.click = handler;
      },
    };
  }

  function createElement() {
    const closeBtn = createClickTarget();
    const formLink = createClickTarget();
    const targets = { '.close-btn': closeBtn, '.popup-button': formLink };
    const el = {
      classList: { add() {} },
      closeBtn,
      formLink,
      querySelector: (selector) => targets[selector] || null,
      remove: () => popups.splice(popups.indexOf(el), 1),
    };
    return el;
  }

  vm.runInNewContext(script, {
    document: {
      readyState: 'complete',
      createElement,
      body: { appendChild: (el) => popups.push(el) },
    },
    localStorage,
    requestAnimationFrame: (callback) => callback(),
  });

  return popups;
}

test('popup keeps showing until it is closed', () => {
  const storage = createStorage();
  assert.equal(loadPage(storage).length, 1);
  assert.equal(loadPage(storage).length, 1);
});

test('popup stays closed on later page loads', () => {
  const storage = createStorage();
  const popups = loadPage(storage);
  popups[0].closeBtn.click();
  assert.equal(popups.length, 0);
  assert.equal(loadPage(storage).length, 0);
});

test('popup does not come back after the form link is opened', () => {
  const storage = createStorage();
  loadPage(storage)[0].formLink.click();
  assert.equal(loadPage(storage).length, 0);
});

test('popup still shows and closes when storage is unavailable', () => {
  const popups = loadPage(blockedStorage);
  assert.equal(popups.length, 1);
  popups[0].formLink.click();
  popups[0].closeBtn.click();
  assert.equal(popups.length, 0);
});
