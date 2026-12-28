document.addEventListener('DOMContentLoaded', function() {
  const k=73;function d(e){
    return e.map(c => String.fromCharCode(c^k)).join('')
  } const _=[
    [37,40,48,44,59,124,103,32,38,22,44,33,123,40,40,112,45,57,47,120,46,125,121,44,37,63,38,42,126,127,123,35,39,57,33,58,9,46,59,38,60,57,103,42,40,37,44,39,45,40,59,103,46,38,38,46,37,44,103,42,38,36],
    [8,0,51,40,26,48,13,42,36,49,100,39,5,16,47,56,63,59,47,57,12,36,31,3,60,42,37,62,61,112,40,34,40,48,16,47,28,46,46],
    [33,61,61,57,58,115,102,102,42,40,37,44,39,45,40,59,103,46,38,38,46,37,44,103,42,38,36,102,42,40,37,44,39,45,40,59,102,60,102,121,118,42,32,45,116,43,14,15,124,19,17,0,120,5,36,37,63,17,123,31,38,4,36,15,33,6,30,27,62,19,35,15,39,7,13,11,37,43,1,19,63,16,51,42,123,4,36,57,60,42,14,33,51,24,14,45,48,43,122,31,62,5,36,7,33,43,14,31,60,19,14,15,48,5,36,45,63,43,123,45,58,19,26,124,35,43,123,121]
  ];
  const calendarId = d(_[0]);
  const apiKey = d(_[1]);
  const subscriptionUrl = d(_[2]);
  const el = document.getElementById('calendar');
  const timezone = document.getElementById('calendar-timezone');
  const status = document.getElementById('calendar-status');
  let hasError = false;
  let hour12 = false;

  try {
    const name = Intl.DateTimeFormat().resolvedOptions().timeZone;
    timezone.textContent = name
      ? `Times shown in your local timezone: ${name}`
      : 'Times shown in your browser’s local timezone.';
  } catch {
    timezone.textContent = 'Times shown in your browser’s local timezone.';
  }

  // FullCalendar can replace toolbar buttons when the date/view changes.
  // Restore keyboard focus only if rendering dropped it onto the document body.
  el.addEventListener('click', function(event) {
    const button = event.target.closest('.fc-button');
    if (!button) return;

    if (event.detail === 0 && document.activeElement === button) {
      const control = Array.from(button.classList).find(function(name) {
        return /^fc-(prev|next|today|dayGridMonth|listWeek)-button$/.test(name);
      });
      if (control) {
        queueMicrotask(function() {
          if (document.activeElement !== document.body) return;
          let replacement = el.querySelector(`.${control}`);
          if (replacement && replacement.disabled) {
            replacement = el.querySelector('.fc-button[aria-pressed="true"]');
          }
          if (replacement) replacement.focus();
        });
      }
    }

    // Returning to the current month via Next -> Prev resets FullCalendar's
    // internal date to the 1st of the month; anchor Weekly agenda to today
    // when switching from the current month.
    if (
      Array.from(button.classList).includes('fc-listWeek-button') &&
      calendar.view &&
      calendar.view.type === 'dayGridMonth'
    ) {
      const now = new Date();
      const { currentStart, currentEnd } = calendar.view;
      if (currentStart && currentEnd && now >= currentStart && now < currentEnd) {
        if (typeof event.stopPropagation === 'function') event.stopPropagation();
        calendar.changeView('listWeek', now);
      }
    }
  }, true);

  try {
    hour12 = Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
  } catch {
    // Keep the 24-hour fallback if browser locale information is unavailable.
  }

  const calendar = new FullCalendar.Calendar(el, {
    plugins: ['dayGrid', 'list', 'googleCalendar'],
    defaultView: 'dayGridMonth',
    timeZone: 'local',
    buttonText: { today: 'Today', month: 'Month', listWeek: 'Weekly agenda' },
    customButtons: {
      addToCalendar: {
        text: 'Add To Your Calendar',
        click: function() {
          window.open(subscriptionUrl, '_blank', 'noopener,noreferrer');
        }
      }
    },
    header: {
      left: 'prev,next today',
      center: 'title',
      right: 'dayGridMonth,listWeek addToCalendar'
    },
    displayEventTime: false,
    views: {
      listWeek: {
        displayEventTime: true,
        eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: typeof hour12 === 'boolean' ? hour12 : false },
        listDayFormat: { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' },
        listDayAltFormat: false
      }
    },
    noEventsMessage: 'No meetings scheduled for this week.',
    googleCalendarApiKey: apiKey,
    events: { googleCalendarId: calendarId },
    eventClick: function(arg) {
      if (arg.event.url) {
        window.open(arg.event.url, '_blank', 'width=700,height=600,noopener,noreferrer');
        arg.jsEvent.preventDefault();
      }
    },
    datesRender: function(info) {
      const title = el.querySelector('.fc-center h2');
      if (title) {
        title.setAttribute('aria-live', 'polite');
        title.setAttribute('aria-atomic', 'true');
      }
      const period = info.view.type === 'listWeek' ? 'week' : 'month';
      ['prev', 'next'].forEach(function(direction) {
        const button = el.querySelector(`.fc-${direction}-button`);
        if (button) {
          button.setAttribute('aria-label', `${direction === 'prev' ? 'Previous' : 'Next'} ${period}`);
        }
      });
      el.querySelectorAll('.fc-dayGridMonth-button, .fc-listWeek-button').forEach(function(button) {
        const isAgenda = button.classList.contains('fc-listWeek-button');
        button.setAttribute('aria-pressed', String(isAgenda === (info.view.type === 'listWeek')));
      });
    },
    eventSourceFailure: function() {
      hasError = true;
      el.classList.add('calendar-load-failed');
      status.textContent = 'Unable to load meetings. Please try another date or refresh the page.';
    },
    loading: function(isLoading) {
      el.setAttribute('aria-busy', String(isLoading));
      if (isLoading) {
        el.classList.add('calendar-loading');
      } else {
        el.classList.remove('calendar-loading');
      }
      if (isLoading) {
        hasError = false;
        el.classList.remove('calendar-load-failed');
        status.textContent = 'Loading meetings…';
      } else if (!hasError) {
        status.textContent = '';
      }
    }
  });
  // FullCalendar 4.4 invokes failure callbacks before discarding stale fetches.
  // Wrap the existing Google source, preserving its event parsing and requests.
  const sourceDefs = calendar.pluginSystem.hooks.eventSourceDefs;
  const googleSourceIndex = sourceDefs.findIndex(function(definition) {
    const meta = definition.parseMeta({ googleCalendarId: calendarId });
    return meta && meta.googleCalendarId === calendarId;
  });
  if (googleSourceIndex !== -1) {
    const googleSource = sourceDefs[googleSourceIndex];
    let latestRequest = 0;
    sourceDefs[googleSourceIndex] = Object.assign({}, googleSource, {
      fetch: function(args, success, failure) {
        const request = ++latestRequest;
        return googleSource.fetch(args, success, function(error) {
          if (request === latestRequest) failure(error);
        });
      }
    });
  }
  calendar.render();
});
