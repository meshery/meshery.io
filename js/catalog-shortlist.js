(function () {
'use strict';
var root = document.querySelector('.cstore');
if (!root) return;
var KEY = 'meshery.catalog.shortlist.v1';
var cards = Array.from(root.querySelectorAll('.cstore-card'));
var designs = new Map();
cards.forEach(function (card) {
  designs.set(card.dataset.designId, card);
});
var ids = [];
var selected = new Set();
var persistent = true;
var notice = document.getElementById('shortlist-notice');
var list = document.getElementById('shortlist-list');
var count = document.getElementById('shortlist-count');
var empty = document.getElementById('shortlist-empty');
var compare = document.getElementById('shortlist-compare');
var table = document.getElementById('shortlist-table');
var comparison = document.getElementById('shortlist-comparison');
var live = document.getElementById('shortlist-feedback');
var unavailable = 'Browser storage is unavailable. Saved designs will last only for this visit.';
var invalid = 'Saved designs could not be read. Your shortlist starts empty.';

function read() {
  var raw;
  try {
    raw = localStorage.getItem(KEY);
  } catch {
    persistent = false;
    notice.textContent = unavailable;
    return ids.slice();
  }
  if (raw === null) return [];
  try {
    var data = JSON.parse(raw);
    if (!Array.isArray(data)) throw new TypeError('Invalid shortlist');
    return Array.from(new Set(data.filter(function (id) {
      return typeof id === 'string' && id.length > 0;
    })));
  } catch {
    notice.textContent = invalid;
    return [];
  }
}
function write() {
  if (!persistent) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    persistent = false; notice.textContent = unavailable;
  }
}
function reconcile() {
  var valid = ids.filter(function (id) {
    return designs.has(id);
  });
  var removed = ids.length - valid.length;
  ids = valid;
  if (removed) {
    notice.textContent = 'Some saved designs are no longer available and were removed from your shortlist.';
    write();
  }
}
function el(tag, text, className) {
  var node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function render(preserveComparison) {
  var focused = document.activeElement;
  var restoreFocus = focused && list.contains(focused);
  var replacement;
  var selectedCount = selected.size;
  selected.forEach(function (id) {
    if (ids.indexOf(id) === -1) selected.delete(id);
  });
  count.textContent = String(ids.length);
  empty.hidden = ids.length !== 0;
  cards.forEach(function (card) {
    var button = card.querySelector('.shortlist-save');
    var saved = ids.indexOf(card.dataset.designId) !== -1;
    button.setAttribute('aria-pressed', String(saved));
    button.textContent = saved ? 'Saved' : 'Save';
    button.setAttribute('aria-label', (saved ? 'Remove ' : 'Save ') + card.dataset.name + (saved ? ' from saved designs' : ' to saved designs'));
  });
  list.replaceChildren();
  ids.forEach(function (id) {
    var card = designs.get(id);
    var item = el('li', undefined, 'shortlist-item');
    var label = el('label', undefined, 'shortlist-choice');
    var checkbox = el('input');
    checkbox.type = 'checkbox'; checkbox.checked = selected.has(id);
    checkbox.setAttribute('aria-label', 'Select ' + card.dataset.name + ' for comparison');
    checkbox.addEventListener('change', function () {
      if (checkbox.checked) selected.add(id); else selected.delete(id);
      compare.disabled = selected.size < 2;
      table.hidden = true; comparison.hidden = true;
    });
    label.append(checkbox, el('span', card.dataset.name));
    var link = el('a', 'View design');
    link.setAttribute('aria-label', 'View ' + card.dataset.name);
    link.href = card.querySelector('.cstore-card-link').getAttribute('href');
    var remove = el('button', 'Remove'); remove.type = 'button';
    remove.setAttribute('aria-label', 'Remove ' + card.dataset.name + ' from saved designs');
    remove.addEventListener('click', function () {
      toggle(id); document.getElementById('shortlist-toggle').focus();
    });
    [checkbox, link, remove].forEach(function (control, index) {
      control.dataset.designId = id;
      control.dataset.action = String(index);
      if (restoreFocus && focused.dataset.designId === id && focused.dataset.action === String(index)) replacement = control;
    });
    item.append(label, link, remove); list.appendChild(item);
  });
  compare.disabled = selected.size < 2;
  var keepComparisonOpen = preserveComparison && !comparison.hidden && selected.size === selectedCount;
  if (!keepComparisonOpen) {
    table.hidden = true; comparison.hidden = true;
  }
  if (restoreFocus) (replacement || document.getElementById('shortlist-toggle')).focus();
  else if (!keepComparisonOpen && focused && comparison.contains(focused)) (compare.disabled ? document.getElementById('shortlist-toggle') : compare).focus();
}
function toggle(id) {
  if (!designs.has(id)) return;
  // Preserve the action shown to the visitor, while merging writes from other tabs.
  var removing = ids.indexOf(id) !== -1;
  if (persistent) {
    ids = read(); reconcile();
  }
  if (removing) {
    ids = ids.filter(function (saved) {
      return saved !== id;
    });
    selected.delete(id);
    live.textContent = designs.get(id).dataset.name + ' removed from saved designs.';
  } else {
    if (ids.indexOf(id) === -1) ids.push(id);
    live.textContent = designs.get(id).dataset.name + ' added to saved designs.';
  }
  write(); render();
}
cards.forEach(function (card) {
  card.querySelector('.shortlist-save').addEventListener('click', function () {
    toggle(card.dataset.designId);
  });
});
document.getElementById('shortlist-toggle').addEventListener('click', function () {
  var panel = document.getElementById('shortlist-panel');
  panel.hidden = !panel.hidden;
  this.setAttribute('aria-expanded', String(!panel.hidden));
});
compare.addEventListener('click', function () {
  var chosen = ids.filter(function (id) {
    return selected.has(id);
  });
  if (chosen.length < 2) return;
  table.replaceChildren();
  var caption = el('caption', 'Comparison of selected designs'); table.appendChild(caption);
  var head = el('thead'); var header = el('tr'); var heading = el('th', 'Design'); heading.scope = 'col'; header.appendChild(heading);
  chosen.forEach(function (id) {
    var th = el('th', designs.get(id).dataset.name); th.scope = 'col'; header.appendChild(th);
  });
  head.appendChild(header); table.appendChild(head);
  var body = el('tbody');
  [['Category', 'type'], ['Technologies', 'tech'], ['Description', 'description']].forEach(function (field) {
    var row = el('tr'); var th = el('th', field[0]); th.scope = 'row'; row.appendChild(th);
    chosen.forEach(function (id) {
      var value = designs.get(id).dataset[field[1]] || 'Not provided';
      row.appendChild(el('td', field[1] === 'tech' ? value.replace(/\|/g, ', ') : value));
    });
    body.appendChild(row);
  });
  var row = el('tr'); var th = el('th', 'Details'); th.scope = 'row'; row.appendChild(th);
  chosen.forEach(function (id) {
    var td = el('td'); var a = el('a', 'View design'); a.href = designs.get(id).querySelector('.cstore-card-link').getAttribute('href'); a.setAttribute('aria-label', 'View ' + designs.get(id).dataset.name); td.appendChild(a); row.appendChild(td);
  });
  body.appendChild(row); table.appendChild(body); table.hidden = false;
  comparison.hidden = false; comparison.focus();
});
window.addEventListener('storage', function (event) {
  if (!persistent || (event.key !== KEY && event.key !== null)) return;
  try {
    if (event.storageArea !== localStorage) return;
  } catch {
    persistent = false; notice.textContent = unavailable; return;
  }
  var previous = JSON.stringify(ids);
  ids = read(); reconcile();
  if (JSON.stringify(ids) !== previous) {
    render(true); live.textContent = 'Saved designs updated from another tab.';
  }
});
ids = read(); reconcile(); render();
})();
