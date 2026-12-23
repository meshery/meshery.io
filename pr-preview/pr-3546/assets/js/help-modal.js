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

  function isOpen() {
    return modal.getAttribute("aria-hidden") === "false";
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
    lastTrigger = document.activeElement && typeof document.activeElement.focus === "function"
      ? document.activeElement
      : openButton;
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

  document.addEventListener("keydown", function (event) {
    if (!isOpen()) return;
    if (event.key === "Escape" || event.key === "Esc") {
      event.preventDefault();
      closeModal();
      return;
    }
    if (event.key === "Tab") {
      var focusable = getFocusable();
      if (!focusable.length) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  });
})();
