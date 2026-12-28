const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../js/calendar.js'), 'utf8');

function setup(intl = Intl, NowDate = Date) {
  let ready;
  let options;
  let rendered = false;
  const opened = [];
  const attrs = {};
  const classes = new Set();
  const listeners = {};
  const pending = [];
  function button(isAgenda) {
    const attributes = {};
    return {
      attributes,
      classList: { contains: (name) => isAgenda && name === 'fc-listWeek-button' },
      setAttribute: (key, value) => { attributes[key] = value; }
    };
  }
  const buttons = [button(false), button(true)];
  const navigation = { '.fc-prev-button': button(false), '.fc-next-button': button(false) };
  const el = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value) },
    setAttribute: (key, value) => { attrs[key] = value; },
    querySelector: (selector) => navigation[selector],
    querySelectorAll: () => buttons
  };
  const timezone = { textContent: '' };
  const status = { textContent: '' };
  const elements = { calendar: el, 'calendar-timezone': timezone, 'calendar-status': status };
  const document = {
    body: {},
    activeElement: null,
    addEventListener: (name, fn) => { assert.equal(name, 'DOMContentLoaded'); ready = fn; },
    getElementById: (id) => elements[id]
  };
  const requests = [];
  let calendar;
  const googleSource = {
    parseMeta: (raw) => raw.googleCalendarId ? raw : null,
    fetch: (args, success, failure) => { requests.push({ args, success, failure }); }
  };
  const FullCalendar = { Calendar: class {
    constructor(element, config) {
      assert.equal(element, el);
      options = config;
      calendar = this;
      this.pluginSystem = { hooks: { eventSourceDefs: [googleSource] } };
    }
    render() { rendered = true; }
  } };
  vm.runInNewContext(source, { document, FullCalendar, Intl: intl, Date: NowDate, queueMicrotask: (fn) => pending.push(fn), window: { open: (...args) => opened.push(args) } });
  ready();
  return { options, rendered, timezone, status, buttons, navigation, attrs, classes, opened, listeners, pending, document, calendar, requests, googleSource };
}

test('calendar preserves month defaults and configures weekly agenda', () => {
  const { options, rendered } = setup();
  assert.ok(rendered);
  assert.equal(options.defaultView, 'dayGridMonth');
  assert.equal(options.timeZone, 'local');
  assert.equal(options.displayEventTime, false);
  assert.equal(options.views.listWeek.displayEventTime, true);
  assert.equal(typeof options.views.listWeek.eventTimeFormat.hour12, 'boolean');
  assert.match(options.header.left, /prev,next today/);
  assert.match(options.header.right, /dayGridMonth,listWeek/);
  assert.match(options.header.right, /addToCalendar/);
  assert.match(options.noEventsMessage, /No meetings/);
  assert.ok(options.events.googleCalendarId);
});

test('timezone label uses resolved browser timezone and has a safe fallback', () => {
  const resolved = setup({ DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'Asia/Kolkata' }) }) });
  assert.match(resolved.timezone.textContent, /Asia\/Kolkata/);
  const unavailable = setup({ DateTimeFormat: () => { throw new Error('unsupported'); } });
  assert.match(unavailable.timezone.textContent, /browser’s local timezone/);
});

test('meeting time format follows the browser hour preference with a safe fallback', () => {
  for (const hour12 of [true, false]) {
    const intl = { DateTimeFormat: (_locale, options) => ({
      resolvedOptions: () => options ? { hour12 } : { timeZone: 'Asia/Kolkata' }
    }) };
    assert.equal(setup(intl).options.views.listWeek.eventTimeFormat.hour12, hour12);
  }
  const unsupported = { DateTimeFormat: () => { throw new Error('unsupported'); } };
  assert.equal(setup(unsupported).options.views.listWeek.eventTimeFormat.hour12, false);
  const missing = { DateTimeFormat: () => ({ resolvedOptions: () => ({}) }) };
  assert.equal(setup(missing).options.views.listWeek.eventTimeFormat.hour12, false);
});

test('view state reflects the active view without disabling navigation', () => {
  const { options, buttons, navigation } = setup();
  options.datesRender({ view: { type: 'dayGridMonth' } });
  assert.equal(buttons[0].attributes['aria-pressed'], 'true');
  assert.equal(buttons[1].attributes['aria-pressed'], 'false');
  options.datesRender({ view: { type: 'listWeek' } });
  assert.equal(buttons[0].attributes['aria-pressed'], 'false');
  assert.equal(buttons[1].attributes['aria-pressed'], 'true');
  assert.equal(navigation['.fc-prev-button'].attributes['aria-label'], 'Previous week');
  assert.equal(navigation['.fc-next-button'].attributes['aria-label'], 'Next week');
});

test('loading failure remains distinct from an empty week and clears on retry', () => {
  const { options, attrs, classes, status } = setup();
  options.loading(true);
  assert.equal(attrs['aria-busy'], 'true');
  assert.match(status.textContent, /Loading/);
  assert.ok(classes.has('calendar-loading'));
  options.eventSourceFailure();
  options.loading(false);
  assert.equal(attrs['aria-busy'], 'false');
  assert.equal(classes.has('calendar-loading'), false);
  assert.match(status.textContent, /Unable to load/);
  assert.ok(classes.has('calendar-load-failed'));
  options.loading(true);
  options.loading(false);
  assert.equal(status.textContent, '');
  assert.equal(classes.has('calendar-load-failed'), false);
});

test('late failure from a superseded request does not overwrite the current week', () => {
  const state = setup();
  const source = state.calendar.pluginSystem.hooks.eventSourceDefs[0];
  let failures = 0;
  let successes = 0;
  source.fetch({}, () => { successes++; }, () => { failures++; });
  source.fetch({}, () => { successes++; }, () => { failures++; });
  state.requests[1].success({ rawEvents: [] });
  state.requests[0].failure({ message: 'outdated' });
  assert.equal(successes, 1);
  assert.equal(failures, 0);
  state.requests[1].failure({ message: 'current' });
  assert.equal(failures, 1);
  assert.notEqual(source, state.googleSource);
});

test('calendar subscription opens without an opener or referrer', () => {
  const { options, opened } = setup();
  options.customButtons.addToCalendar.click();
  assert.equal(opened.length, 1);
  assert.equal(opened[0][1], '_blank');
  assert.equal(opened[0][2], 'noopener,noreferrer');
});

test('event links retain popup behavior', () => {
  const { options, opened } = setup();
  let prevented = false;
  options.eventClick({ event: { url: 'https://example.com/event' }, jsEvent: { preventDefault() { prevented = true; } } });
  assert.equal(opened[0][0], 'https://example.com/event');
  assert.equal(opened[0][1], '_blank');
  assert.match(opened[0][2], /noopener,noreferrer/);
  assert.ok(prevented);
  options.eventClick({ event: {}, jsEvent: { preventDefault() { throw new Error('unexpected preventDefault'); } } });
  assert.equal(opened.length, 1);
});

function keyboardControl(state, name = 'fc-next-button', detail = 0) {
  const original = { classList: [name] };
  state.document.activeElement = original;
  state.listeners.click({ target: { closest: () => original }, detail });
}

test('keyboard navigation restores the replacement toolbar button after rendering', () => {
  const state = setup();
  let focused = false;
  state.navigation['.fc-next-button'].focus = () => { focused = true; };
  keyboardControl(state);
  state.document.activeElement = state.document.body;
  state.pending.forEach(fn => fn());
  assert.ok(focused);
});

test('focus restoration does not steal deliberate focus or run on pointer clicks', () => {
  const state = setup();
  state.navigation['.fc-next-button'].focus = () => assert.fail('focus stolen');
  keyboardControl(state);
  state.document.activeElement = {};
  state.pending.forEach(fn => fn());
  const pointer = setup();
  keyboardControl(pointer, 'fc-next-button', 1);
  assert.equal(pointer.pending.length, 0);
});

test('Today moves lost keyboard focus to the active view when it becomes disabled', () => {
  const state = setup();
  let focused = false;
  state.navigation['.fc-today-button'] = { disabled: true };
  state.navigation['.fc-button[aria-pressed="true"]'] = { focus: () => { focused = true; } };
  keyboardControl(state, 'fc-today-button');
  state.document.activeElement = state.document.body;
  state.pending.forEach(fn => fn());
  assert.ok(focused);
});

test('calendar date title exposes polite, atomic updates', () => {
  const state = setup();
  const attributes = {};
  state.navigation['.fc-center h2'] = { setAttribute: (key, value) => { attributes[key] = value; } };
  state.options.datesRender({ view: { type: 'listWeek' } });
  assert.deepEqual(attributes, { 'aria-live': 'polite', 'aria-atomic': 'true' });
});

function fixedDateClass(fixed) {
  return class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [fixed.getTime()]));
    }
    static now() {
      return fixed.getTime();
    }
  };
}

test('switching from the current month to Weekly agenda anchors to today', () => {
  const midMonth = new Date(2026, 11, 16, 12, 0, 0);
  const state = setup(Intl, fixedDateClass(midMonth));
  const currentStart = new Date(2026, 11, 1);
  const currentEnd = new Date(2027, 0, 1);
  const calls = [];
  let stopped = false;
  state.calendar.view = { type: 'dayGridMonth', currentStart, currentEnd };
  state.calendar.changeView = (viewName, date) => calls.push({ viewName, date });

  const agendaButton = { classList: ['fc-button', 'fc-listWeek-button'] };
  state.listeners.click({
    target: { closest: () => agendaButton },
    detail: 1,
    stopPropagation: () => { stopped = true; }
  });

  assert.ok(stopped);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].viewName, 'listWeek');
  assert.equal(calls[0].date.toDateString(), midMonth.toDateString());
});

test('switching from a non-current month to Weekly agenda keeps FullCalendar default date', () => {
  const midMonth = new Date(2026, 11, 16, 12, 0, 0);
  const state = setup(Intl, fixedDateClass(midMonth));
  const nextMonthStart = new Date(2027, 0, 1);
  const nextMonthEnd = new Date(2027, 1, 1);
  let called = false;
  let stopped = false;
  state.calendar.view = { type: 'dayGridMonth', currentStart: nextMonthStart, currentEnd: nextMonthEnd };
  state.calendar.changeView = () => { called = true; };

  const agendaButton = { classList: ['fc-button', 'fc-listWeek-button'] };
  state.listeners.click({
    target: { closest: () => agendaButton },
    detail: 1,
    stopPropagation: () => { stopped = true; }
  });

  assert.equal(stopped, false);
  assert.equal(called, false);
});

test('keyboard activation of Weekly agenda from the current month anchors to today and restores focus', () => {
  const midMonth = new Date(2026, 11, 16, 12, 0, 0);
  const state = setup(Intl, fixedDateClass(midMonth));
  const currentStart = new Date(2026, 11, 1);
  const currentEnd = new Date(2027, 0, 1);
  const calls = [];
  let stopped = false;
  let focused = false;
  state.navigation['.fc-listWeek-button'] = { focus: () => { focused = true; } };
  state.calendar.view = { type: 'dayGridMonth', currentStart, currentEnd };
  state.calendar.changeView = (viewName, date) => {
    calls.push({ viewName, date });
    state.document.activeElement = state.document.body;
  };

  const agendaButton = { classList: ['fc-button', 'fc-listWeek-button'] };
  state.document.activeElement = agendaButton;
  state.listeners.click({
    target: { closest: () => agendaButton },
    detail: 0,
    stopPropagation: () => { stopped = true; }
  });
  state.pending.forEach((fn) => fn());

  assert.ok(stopped);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].viewName, 'listWeek');
  assert.equal(calls[0].date.toDateString(), midMonth.toDateString());
  assert.ok(focused);
});
