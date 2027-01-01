(function () {
  "use strict";

  var modal = document.getElementById("modal");
  if (!modal) return;

  var openButton = document.getElementById("video-modal");
  var video = document.getElementById("video");
  var closeButton = modal.querySelector(".close-video");
  var lastTrigger = null;
  var previousOverflow = "";
  var lastTabShiftKey = false;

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
      return !el.hidden;
    });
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
    if (video && typeof video.play === "function") {
      var playResult = video.play();
      if (playResult && typeof playResult.catch === "function") {
        playResult.catch(function () {});
      }
    }
    var target = closeButton || getFocusable()[0];
    if (target && typeof target.focus === "function") {
      target.focus();
    }
  }

  function closeModal() {
    if (!isOpen()) return;
    if (video && typeof video.pause === "function") {
      video.pause();
    }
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
