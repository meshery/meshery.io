(function () {
if (typeof window === 'undefined' || typeof document === 'undefined') return;
if (window.__talksModalInitialized) return;
window.__talksModalInitialized = true;

var lastTriggerByModal = new WeakMap();

function isModalOpen(modal) {
  return Boolean(
    modal &&
      ((modal.classList && modal.classList.contains('is-open')) ||
        (modal.style && modal.style.visibility === 'visible'))
  );
}

function getOpenModal() {
  var modals = document.querySelectorAll('.modal-window');
  for (var i = 0; i < modals.length; i++) {
    if (isModalOpen(modals[i])) return modals[i];
  }
  return null;
}

function getFocusableElements(modal) {
  if (!modal || typeof modal.querySelectorAll !== 'function') return [];
  var candidates = modal.querySelectorAll(
    'button:not([disabled]), a[href], iframe[src], [tabindex]:not([tabindex="-1"])'
  );
  var focusable = [];
  for (var i = 0; i < candidates.length; i++) {
    var el = candidates[i];
    if (!el.getAttribute || el.getAttribute('aria-hidden') !== 'true') {
      focusable.push(el);
    }
  }
  return focusable;
}

function resetVideoFrame(modal) {
  if (!modal || typeof modal.querySelector !== 'function') return;
  var iframe = modal.querySelector('iframe');
  if (iframe && iframe.src) {
    var src = iframe.src;
    iframe.src = src;
  }
}

function closeModal(modal, options) {
  if (!isModalOpen(modal)) return;

  var shouldRestoreFocus = !options || options.restoreFocus !== false;

  if (modal.classList) modal.classList.remove('is-open');
  modal.style.visibility = 'hidden';
  modal.style.opacity = '0';
  modal.style.pointerEvents = 'none';
  if (typeof modal.setAttribute === 'function') {
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('inert', '');
  }
  resetVideoFrame(modal);

  if (!getOpenModal() && document.body && document.body.classList) {
    document.body.classList.remove('modal-open');
  }

  var trigger = lastTriggerByModal.get(modal);
  lastTriggerByModal.delete(modal);
  if (trigger && typeof trigger.setAttribute === 'function') {
    trigger.setAttribute('aria-expanded', 'false');
  }
  if (shouldRestoreFocus && trigger && typeof trigger.focus === 'function') {
    trigger.focus();
  }
}

function openModal(modal, triggerEl) {
  if (!modal) return;

  var currentlyOpen = getOpenModal();
  if (currentlyOpen && currentlyOpen !== modal) {
    closeModal(currentlyOpen, { restoreFocus: false });
  }

  var trigger = triggerEl || document.activeElement || null;
  lastTriggerByModal.set(modal, trigger);

  if (modal.classList) modal.classList.add('is-open');
  modal.style.visibility = 'visible';
  modal.style.opacity = '1';
  modal.style.pointerEvents = 'auto';
  if (typeof modal.setAttribute === 'function') {
    modal.setAttribute('aria-hidden', 'false');
  }
  if (typeof modal.removeAttribute === 'function') {
    modal.removeAttribute('inert');
  }
  if (trigger && typeof trigger.setAttribute === 'function') {
    trigger.setAttribute('aria-expanded', 'true');
  }
  if (document.body && document.body.classList) {
    document.body.classList.add('modal-open');
  }

  var closeButton = modal.querySelector ? modal.querySelector('.modal-close') : null;
  if (closeButton && typeof closeButton.focus === 'function') {
    closeButton.focus();
  } else if (typeof modal.focus === 'function') {
    modal.focus();
  }
}

function initTalksModals() {
  var openButtons = document.querySelectorAll('[data-modal-id]');
  openButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var modalId = btn.getAttribute('data-modal-id');
      if (!modalId) return;
      var modal = document.getElementById(modalId);
      if (modal) openModal(modal, btn);
    });
  });

  var closeButtons = document.querySelectorAll('.modal-close');
  closeButtons.forEach(function (btn) {
    btn.addEventListener('click', function () {
      var modal = btn.closest ? btn.closest('.modal-window') : null;
      closeModal(modal);
    });
  });

  window.addEventListener('click', function (event) {
    var target = event && event.target;
    if (target && target.classList && target.classList.contains('modal-window') && isModalOpen(target)) {
      closeModal(target);
    }
  });

  document.addEventListener('keydown', function (event) {
    var open = getOpenModal();
    if (!open || !event) return;

    if (event.key === 'Escape' || event.key === 'Esc') {
      event.preventDefault();
      closeModal(open);
      return;
    }

    if (event.key === 'Tab') {
      var focusable = getFocusableElements(open);
      if (focusable.length === 0) return;

      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      var active = document.activeElement;
      var insideModal = typeof open.contains === 'function'
        ? open.contains(active)
        : focusable.indexOf(active) !== -1;

      if (!insideModal) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTalksModals);
} else {
  initTalksModals();
}
})();
