'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const repoRoot = path.join(__dirname, '..');
const sources = [
  ['source', fs.readFileSync(path.join(repoRoot, 'js', 'stellarnav.js'), 'utf8')],
  ['minified', fs.readFileSync(path.join(repoRoot, 'js', 'stellarnav.min.js'), 'utf8')],
];

function createEnvironment(source) {
  const windowObject = {innerWidth: 1200, listeners: []};
  const documentObject = {
    activeElement: null,
    listeners: [],
    getElementById() { return null; },
  };

  function makeNode(tag, options = {}) {
    const node = {
      tagName: String(tag).toLowerCase(),
      attributes: {},
      classes: new Set(),
      children: [],
      parentNode: null,
      style: {...(options.style || {})},
      listeners: [],
      textContent: options.textContent || '',
      classList: {
        contains(name) { return node.classes.has(name); },
        add(name) { node.classes.add(name); },
        remove(name) { node.classes.delete(name); },
        toggle(name, force) {
          const shouldAdd = force === undefined ? !node.classes.has(name) : Boolean(force);
          if (shouldAdd) node.classes.add(name);
          else node.classes.delete(name);
          return shouldAdd;
        },
      },
      setAttribute(name, value) {
        const valueString = String(value);
        if (name === 'class') {
          node.classes = new Set(valueString.split(/\s+/).filter(Boolean));
        }
        node.attributes[name] = valueString;
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(node.attributes, name) ? node.attributes[name] : null;
      },
      hasAttribute(name) {
        return Object.prototype.hasOwnProperty.call(node.attributes, name);
      },
      removeAttribute(name) {
        delete node.attributes[name];
      },
      appendChild(child) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = node;
        node.children.push(child);
        return child;
      },
      removeChild(child) {
        const index = node.children.indexOf(child);
        if (index >= 0) node.children.splice(index, 1);
        child.parentNode = null;
        return child;
      },
      insertBefore(child, reference) {
        if (child.parentNode) child.parentNode.removeChild(child);
        child.parentNode = node;
        const index = node.children.indexOf(reference);
        if (index < 0) node.children.push(child);
        else node.children.splice(index, 0, child);
        return child;
      },
      contains(other) {
        let current = other;
        while (current) {
          if (current === node) return true;
          current = current.parentNode;
        }
        return false;
      },
      querySelectorAll(selector) { return queryAll(node, selector); },
      matches(selector) { return matchesSelector(node, selector); },
      getBoundingClientRect() { return {width: 100}; },
    };

    if (options.attrs) {
      Object.entries(options.attrs).forEach(([name, value]) => node.setAttribute(name, value));
    }
    if (options.classes) {
      const classes = Array.isArray(options.classes) ? options.classes : String(options.classes).split(/\s+/);
      classes.filter(Boolean).forEach((name) => node.classList.add(name));
    }
    if (options.display !== undefined) node.style.display = options.display;
    return node;
  }

  function matchSimple(node, token) {
    if (!node || !token || token === '*') return Boolean(node);
    let rest = token.trim();
    const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
    if (tagMatch) {
      if (node.tagName !== tagMatch[0].toLowerCase()) return false;
      rest = rest.slice(tagMatch[0].length);
    }
    const classes = rest.match(/\.[\w-]+/g) || [];
    return classes.every((name) => node.classes.has(name.slice(1)));
  }

  function matchesTokens(node, tokens) {
    if (!tokens.length || !matchSimple(node, tokens[tokens.length - 1])) return false;
    let ancestor = node.parentNode;
    for (let i = tokens.length - 2; i >= 0; i--) {
      while (ancestor && !matchSimple(ancestor, tokens[i])) ancestor = ancestor.parentNode;
      if (!ancestor) return false;
      ancestor = ancestor.parentNode;
    }
    return true;
  }

  function matchesSelector(node, selector) {
    return selector.split(',').some((part) => (
      matchesTokens(node, part.trim().split(/\s+/).filter(Boolean))
    ));
  }

  function descendants(root) {
    const result = [];
    const stack = [...root.children].reverse();
    while (stack.length) {
      const node = stack.pop();
      result.push(node);
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    }
    return result;
  }

  function queryAll(root, rawSelector) {
    const selector = rawSelector.trim();
    const firstOnly = selector.endsWith(':first');
    const body = firstOnly ? selector.slice(0, -':first'.length).trim() : selector;
    let nodes;
    if (body.includes('>')) {
      const tokens = body.split(/\s*>\s*/).filter(Boolean);
      let current = [root];
      for (const token of tokens) {
        current = current.flatMap((node) => (
          node.children.filter((child) => matchSimple(child, token))
        ));
      }
      nodes = current;
    } else {
      const tokens = body.split(/\s+/).filter(Boolean);
      nodes = descendants(root).filter((node) => matchesTokens(node, tokens));
    }
    return firstOnly ? nodes.slice(0, 1) : nodes;
  }

  function parseSnippet(html) {
    const match = html.trim().match(/^<([a-zA-Z0-9-]+)([^>]*)>/);
    if (!match) return makeNode('div');
    const attrs = {};
    const attrPattern = /([^\s=]+)\s*=\s*"([^"]*)"/g;
    let attrMatch;
    while ((attrMatch = attrPattern.exec(match[2]))) {
      attrs[attrMatch[1]] = attrMatch[2];
    }
    return makeNode(match[1], {attrs});
  }

  function closestMatch(target, root, selector) {
    let current = target;
    while (current) {
      if (matchesSelector(current, selector)) return current;
      if (current === root) break;
      current = current.parentNode;
    }
    return null;
  }

  function dispatch(target, rawType, props = {}) {
    const [type, namespace] = rawType.split('.');
    const event = {
      type,
      target,
      currentTarget: target,
      relatedTarget: props.relatedTarget || null,
      key: props.key,
      code: props.code,
      defaultPrevented: false,
      propagationStopped: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.propagationStopped = true; },
    };
    if (type === 'focus') documentObject.activeElement = target;
    const bubbles = !['mouseenter', 'mouseleave', 'focus'].includes(type);
    let current = target;
    while (current) {
      event.currentTarget = current;
      for (const listener of (current.listeners || []).slice()) {
        if (listener.type !== type) continue;
        if (listener.selector) {
          const matched = closestMatch(target, current, listener.selector);
          if (matched) listener.handler.call(matched, event);
        } else {
          listener.handler.call(current, event);
        }
        if (event.propagationStopped) return event;
      }
      if (!bubbles) break;
      current = current.parentNode;
    }
    return event;
  }

  function widget(input) {
    if (input && input.__isJQuery) return input;
    let nodes;
    if (input === null || input === undefined) nodes = [];
    else if (typeof input === 'string') nodes = queryAll(documentRoot, input);
    else if (Array.isArray(input)) nodes = input;
    else nodes = [input];

    const wrapper = {
      __isJQuery: true,
      length: nodes.length,
      each(callback) {
        nodes.forEach((node, index) => callback.call(node, index, node));
        return wrapper;
      },
      addClass(names) {
        const classes = Array.isArray(names) ? names : String(names).split(/\s+/);
        nodes.forEach((node) => classes.filter(Boolean).forEach((name) => node.classList.add(name)));
        return wrapper;
      },
      removeClass(names) {
        const classes = Array.isArray(names) ? names : String(names).split(/\s+/);
        nodes.forEach((node) => classes.filter(Boolean).forEach((name) => node.classList.remove(name)));
        return wrapper;
      },
      toggleClass(name, force) {
        nodes.forEach((node) => node.classList.toggle(name, force));
        return wrapper;
      },
      hasClass(name) {
        return nodes.some((node) => node.classList && node.classList.contains(name));
      },
      attr(name, value) {
        if (name && typeof name === 'object') {
          nodes.forEach((node) => {
            Object.entries(name).forEach(([key, attrValue]) => node.setAttribute(key, attrValue));
          });
          return wrapper;
        }
        if (arguments.length === 1) {
          return nodes[0] && nodes[0].getAttribute ? nodes[0].getAttribute(name) : undefined;
        }
        nodes.forEach((node) => node.setAttribute(name, value));
        return wrapper;
      },
      removeAttr(name) {
        nodes.forEach((node) => {
          if (name === 'style') node.style = {};
          else node.removeAttribute(name);
        });
        return wrapper;
      },
      css(properties) {
        nodes.forEach((node) => Object.assign(node.style, properties));
        return wrapper;
      },
      width(value) {
        if (value !== undefined) {
          nodes.forEach((node) => { node._width = value; });
          return wrapper;
        }
        if (nodes[0] === windowObject) return windowObject.innerWidth;
        return nodes[0] && nodes[0].getBoundingClientRect ? nodes[0].getBoundingClientRect().width : 0;
      },
      find(selector) {
        const result = [];
        nodes.forEach((node) => result.push(...queryAll(node, selector)));
        return widget(result);
      },
      children(selector) {
        const result = [];
        nodes.forEach((node) => {
          node.children.forEach((child) => {
            if (!selector || matchesSelector(child, selector)) result.push(child);
          });
        });
        return widget(result);
      },
      parent(selector) {
        const result = [];
        nodes.forEach((node) => {
          let current = node.parentNode;
          while (current && selector && !matchesSelector(current, selector)) current = current.parentNode;
          if (current) result.push(current);
        });
        return widget(result);
      },
      closest(selector) {
        const result = [];
        nodes.forEach((node) => {
          let current = node;
          while (current) {
            if (matchesSelector(current, selector)) {
              result.push(current);
              break;
            }
            current = current.parentNode;
          }
        });
        return widget(result);
      },
      siblings(selector) {
        const result = [];
        nodes.forEach((node) => {
          if (!node.parentNode) return;
          node.parentNode.children.forEach((child) => {
            if (child !== node && (!selector || matchesSelector(child, selector))) result.push(child);
          });
        });
        return widget(result);
      },
      next() {
        const result = [];
        nodes.forEach((node) => {
          if (!node.parentNode) return;
          const index = node.parentNode.children.indexOf(node);
          if (index >= 0 && node.parentNode.children[index + 1]) {
            result.push(node.parentNode.children[index + 1]);
          }
        });
        return widget(result);
      },
      first() {
        return widget(nodes.slice(0, 1));
      },
      on(types, selector, handler) {
        if (typeof selector === 'function') {
          handler = selector;
          selector = null;
        }
        types.split(/\s+/).filter(Boolean).forEach((rawType) => {
          const [type, namespace] = rawType.split('.');
          nodes.forEach((node) => {
            if (!node.listeners) node.listeners = [];
            node.listeners.push({type, namespace: namespace || null, selector, handler});
          });
        });
        return wrapper;
      },
      off(rawTypes) {
        rawTypes.split(/\s+/).filter(Boolean).forEach((rawType) => {
          const [type, namespace] = rawType.split('.');
          nodes.forEach((node) => {
            if (!node.listeners) return;
            node.listeners = node.listeners.filter((listener) => {
              if (listener.type !== type) return true;
              if (namespace) return listener.namespace !== namespace;
              return false;
            });
          });
        });
        return wrapper;
      },
      trigger(type, props) {
        let result;
        nodes.forEach((node) => { result = dispatch(node, type, props || {}); });
        return result;
      },
      prepend(content) {
        const child = typeof content === 'string' ? parseSnippet(content) : content;
        nodes.forEach((node) => {
          const firstChild = node.children[0] || null;
          if (firstChild) node.insertBefore(child, firstChild);
          else node.appendChild(child);
        });
        return wrapper;
      },
      append(content) {
        const child = typeof content === 'string' ? parseSnippet(content) : content;
        nodes.forEach((node) => node.appendChild(child));
        return wrapper;
      },
      stop() { return wrapper; },
      delay() { return wrapper; },
      slideDown() {
        nodes.forEach((node) => { node.style.display = 'block'; });
        return wrapper;
      },
      slideUp() {
        nodes.forEach((node) => { node.style.display = 'none'; });
        return wrapper;
      },
      slideToggle() {
        nodes.forEach((node) => {
          node.style.display = node.style.display === 'none' ? 'block' : 'none';
        });
        return wrapper;
      },
      hide() {
        nodes.forEach((node) => { node.style.display = 'none'; });
        return wrapper;
      },
      show() {
        nodes.forEach((node) => { node.style.display = 'block'; });
        return wrapper;
      },
      is(selector) {
        if (selector === ':hidden') return nodes.length > 0 && nodes[0].style.display === 'none';
        if (selector === ':visible') return nodes.length > 0 && nodes[0].style.display !== 'none';
        return nodes.some((node) => matchesSelector(node, selector));
      },
    };

    nodes.forEach((node, index) => { wrapper[index] = node; });
    return wrapper;
  }

  const documentRoot = makeNode('div');
  const nav = makeNode('div', {classes: 'stellarnav'});
  const topList = makeNode('ul', {classes: 'nav-list', display: 'block'});
  nav.appendChild(topList);
  documentRoot.appendChild(nav);

  function createMenu(name, options = {}) {
    const li = makeNode('li', {classes: options.classes || 'nav-item'});
    const attrs = {'aria-haspopup': 'true', 'aria-expanded': 'false'};
    if (options.href) attrs.href = options.href;
    else attrs.role = 'button';
    const trigger = makeNode('a', {classes: 'nav-text', attrs});
    trigger.textContent = name;
    const submenu = makeNode('ul', {classes: 'submenu', display: 'none'});
    li.appendChild(trigger);
    li.appendChild(submenu);
    topList.appendChild(li);
    return {li, trigger, submenu};
  }

  function createSubLink(name, href) {
    const li = makeNode('li');
    const div = makeNode('div', {classes: 'sub-nav-li'});
    const link = makeNode('a', {classes: 'subnav-item', attrs: {href}});
    link.textContent = name;
    div.appendChild(link);
    li.appendChild(div);
    return {li, div, link};
  }

  const resources = createMenu('Resources');
  resources.name = 'Resources';
  const blog = createSubLink('Blog', '/blog');
  resources.submenu.appendChild(blog.li);

  const community = createMenu('Community', {href: '/community'});
  community.name = 'Community';
  const nestedLi = makeNode('li');
  const nestedTrigger = makeNode('a', {classes: 'subnav-item', attrs: {href: '/community'}});
  nestedTrigger.textContent = 'Participate';
  const nestedSubmenu = makeNode('ul', {display: 'none'});
  const nestedLink = createSubLink('Newcomers', '/community/newcomers');
  nestedSubmenu.appendChild(nestedLink.li);
  nestedLi.appendChild(nestedTrigger);
  nestedLi.appendChild(nestedSubmenu);
  community.submenu.appendChild(nestedLi);
  const nested = {name: 'Nested', li: nestedLi, trigger: nestedTrigger, submenu: nestedSubmenu};

  const mega = createMenu('Mega', {classes: 'nav-item mega'});
  mega.name = 'Mega';
  const megaLink = createSubLink('Mega link', '/mega');
  mega.submenu.appendChild(megaLink.li);

  const docsLi = makeNode('li', {classes: 'nav-item'});
  const docsLink = makeNode('a', {classes: 'nav-text', attrs: {href: 'https://docs.meshery.io'}});
  docsLink.textContent = 'Docs';
  docsLi.appendChild(docsLink);
  topList.appendChild(docsLi);

  const outside = makeNode('button');

  const jQuery = widget;
  jQuery.fn = {};
  jQuery.extend = (target, ...rest) => Object.assign(target, ...rest);
  vm.runInNewContext(source, {
    jQuery,
    document: documentObject,
    window: windowObject,
    setTimeout,
    clearTimeout,
    Math,
  });
  jQuery.fn.stellarNav.call(widget(nav), {breakpoint: 768});

  return {
    $: widget,
    window: windowObject,
    document: documentObject,
    nav,
    resources,
    blog,
    community,
    nested,
    nestedLi,
    nestedTrigger,
    nestedSubmenu,
    nestedLink,
    mega,
    megaLink,
    docsLink,
    outside,
    resize(width) {
      windowObject.innerWidth = width;
      dispatch(windowObject, 'resize');
    },
  };
}

function assertSubmenuState(env, item, expanded, visible) {
  const {$} = env;
  assert.equal($(item.li).hasClass('open'), expanded, `${item.name} open class`);
  assert.equal(item.trigger.getAttribute('aria-expanded'), expanded ? 'true' : 'false', `${item.name} aria-expanded`);
  assert.equal(item.submenu.style.display === 'block', visible, `${item.name} submenu visibility`);
}

for (const [label, source] of sources) {
  test(`desktop keyboard toggle syncs open class, aria-expanded and visibility (${label})`, () => {
    const env = createEnvironment(source);
    const {$} = env;
    const trigger = env.resources.trigger;

    assertSubmenuState(env, env.resources, false, false);

    const enter = $(trigger).trigger('keydown', {key: 'Enter'});
    assert.equal(enter.defaultPrevented, true);
    assertSubmenuState(env, env.resources, true, true);

    $(trigger).trigger('keydown', {key: ' '});
    assertSubmenuState(env, env.resources, false, false);

    $(trigger).trigger('click');
    assertSubmenuState(env, env.resources, true, true);

    const escape = $(trigger).trigger('keydown', {key: 'Escape'});
    assert.equal(escape.defaultPrevented, true);
    assertSubmenuState(env, env.resources, false, false);
    assert.equal(env.document.activeElement, trigger);
  });

  test(`hover opens submenu and keeps it open while focus is inside (${label})`, () => {
    const env = createEnvironment(source);
    const {$} = env;

    $(env.resources.li).trigger('mouseenter');
    assertSubmenuState(env, env.resources, true, true);

    $(env.blog.link).trigger('focus');
    $(env.resources.li).trigger('mouseleave');
    assertSubmenuState(env, env.resources, true, true);

    $(env.blog.link).trigger('focusout', {relatedTarget: env.outside});
    assertSubmenuState(env, env.resources, false, false);
  });

  test(`hover closes after the delay when focus is outside (${label})`, async () => {
    const env = createEnvironment(source);
    const {$} = env;

    $(env.resources.li).trigger('mouseenter');
    assertSubmenuState(env, env.resources, true, true);

    $(env.resources.li).trigger('mouseleave');
    assertSubmenuState(env, env.resources, true, true);
    await new Promise((resolve) => setTimeout(resolve, 120));
    assertSubmenuState(env, env.resources, false, false);
  });

  test(`nested, mega and resize keep submenu state in agreement (${label})`, () => {
    const env = createEnvironment(source);
    const {$} = env;

    $(env.community.li).trigger('mouseenter');
    assertSubmenuState(env, env.community, true, true);
    $(env.nestedLi).trigger('mouseenter');
    assertSubmenuState(env, env.nested, true, true);

    $(env.nestedLink.link).trigger('focus');
    $(env.community.li).trigger('mouseleave');
    assertSubmenuState(env, env.community, true, true);
    assertSubmenuState(env, env.nested, true, true);

    $(env.nestedLink.link).trigger('focusout', {relatedTarget: env.outside});
    assertSubmenuState(env, env.nested, false, false);
    assertSubmenuState(env, env.community, false, false);

    $(env.mega.li).trigger('mouseenter');
    assertSubmenuState(env, env.mega, true, true);

    env.resize(500);
    assert.equal(env.nav.classList.contains('mobile'), true);
    assertSubmenuState(env, env.mega, false, false);

    $(env.resources.trigger).trigger('keydown', {key: 'Enter'});
    // On mobile the first Enter still toggles the submenu through the same state helper.
    assertSubmenuState(env, env.resources, true, true);

    env.resize(1200);
    assert.equal(env.nav.classList.contains('desktop'), true);
    assertSubmenuState(env, env.resources, false, false);
  });

  test(`desktop links with real destinations keep navigating (${label})`, () => {
    const env = createEnvironment(source);
    const {$} = env;

    const event = $(env.community.trigger).trigger('keydown', {key: 'Enter'});

    assert.equal(event.defaultPrevented, false);
    assertSubmenuState(env, env.community, false, false);
  });
}
