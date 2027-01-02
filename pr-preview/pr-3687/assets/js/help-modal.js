(function () {
  "use strict";

  var modal = document.getElementById("myModal");
  if (!modal) return;

  var openButton = document.getElementById("myBtn");
  var closeButton = modal.querySelector(".closed");
  var tabs = Array.prototype.slice.call(modal.querySelectorAll('[role="tab"]'));
  var panels = Array.prototype.slice.call(modal.querySelectorAll('[role="tabpanel"]'));
  var lastTrigger = null;
  var previousOverflow = "";
  var lastTabShiftKey = false;

  if (openButton) {
    var openerTag = String(openButton.tagName || "").toUpperCase();
    var isNativeOpener = openerTag === "BUTTON" || openerTag === "A";
    if (!isNativeOpener) {
      if (typeof openButton.getAttribute === "function" && !openButton.getAttribute("role")) {
        openButton.setAttribute("role", "button");
      }
      if (typeof openButton.getAttribute === "function" && openButton.getAttribute("tabindex") === null) {
        openButton.setAttribute("tabindex", "0");
      }
      openButton.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
          event.preventDefault();
          openModal();
        }
      });
    }
  }

  function isOpen() {
    return modal.getAttribute("aria-hidden") === "false";
  }

  function isInsideModal(el) {
    if (!el) return false;
    if (typeof modal.contains === "function") return modal.contains(el);
    return getFocusable().indexOf(el) !== -1;
  }

  function getFocusable() {
    var selector = 'a[href], button:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';
    return Array.prototype.slice.call(modal.querySelectorAll(selector)).filter(function (el) {
      if (el.hidden) return false;
      var panel = typeof el.closest === "function" ? el.closest('[role="tabpanel"]') : null;
      return !panel || !panel.hidden;
    });
  }

  function activateTab(nextTab, moveFocus) {
    var targetId = nextTab.getAttribute("aria-controls");
    tabs.forEach(function (tab) {
      var selected = tab === nextTab;
      tab.classList.toggle("active", selected);
      tab.setAttribute("aria-selected", String(selected));
      tab.setAttribute("tabindex", selected ? "0" : "-1");
    });
    panels.forEach(function (panel) {
      var active = panel.id === targetId;
      panel.hidden = !active;
      panel.style.display = active ? "block" : "none";
    });
    if (moveFocus && typeof nextTab.focus === "function") {
      nextTab.focus();
    }
  }

  function openModal() {
    if (isOpen()) return;
    var active = document.activeElement;
    var hasFocusableActive =
      active &&
      active !== document.body &&
      active !== document.documentElement &&
      typeof active.focus === "function";
    lastTrigger = hasFocusableActive ? active : openButton;
    lastTabShiftKey = false;
    previousOverflow = document.body && document.body.style ? document.body.style.overflow || "" : "";
    modal.hidden = false;
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
    if (document.body && document.body.style) {
      document.body.style.overflow = "hidden";
    }
    var target = closeButton || getFocusable()[0];
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }

  function closeModal() {
    if (!isOpen()) return;
    var videos = modal.querySelectorAll("video");
    Array.prototype.forEach.call(videos, function (video) {
      if (video && typeof video.pause === "function") {
        video.pause();
      }
    });
    modal.style.display = "none";
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
    lastTabShiftKey = false;
    if (document.body && document.body.style) {
      document.body.style.overflow = previousOverflow;
    }
    if (lastTrigger && typeof lastTrigger.focus === "function") {
      lastTrigger.focus();
    }
    lastTrigger = null;
  }

  if (openButton) {
    openButton.addEventListener("click", openModal);
  }

  if (closeButton) {
    closeButton.addEventListener("click", closeModal);
  }

  modal.addEventListener("click", function (event) {
    if (event.target === modal) {
      closeModal();
    }
  });

  tabs.forEach(function (tab, index) {
    tab.addEventListener("click", function () {
      activateTab(tab, false);
    });
    tab.addEventListener("keydown", function (event) {
      if (tabs.length < 2) return;
      var nextIndex = -1;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % tabs.length;
      else if (event.key === "ArrowLeft") nextIndex = (index - 1 + tabs.length) % tabs.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = tabs.length - 1;
      if (nextIndex !== -1) {
        event.preventDefault();
        activateTab(tabs[nextIndex], true);
      }
    });
  });

  document.addEventListener("focusin", function (event) {
    if (!isOpen()) return;
    if (isInsideModal(event.target)) return;
    var focusable = getFocusable();
    if (!focusable.length) return;
    var fallback = lastTabShiftKey ? focusable[focusable.length - 1] : focusable[0];
    if (fallback && typeof fallback.focus === "function") {
      fallback.focus();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (!isOpen()) return;
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key === "Tab") {
      lastTabShiftKey = Boolean(event.shiftKey);
      var focusable = getFocusable();
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      var active = document.activeElement;
      if (focusable.indexOf(active) === -1) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        // Let forward Tab enter native <video controls> shadow DOM; focusin wraps once focus leaves the modal.
        if (String(last.tagName || "").toUpperCase() !== "VIDEO") {
          event.preventDefault();
          first.focus();
        }
      }
    }
  });
})();
