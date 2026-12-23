(function () {
  "use strict";

  var modal = document.getElementById("modal");
  if (!modal) return;

  var openButton = document.getElementById("video-modal");
  var video = document.getElementById("video");
  var closeButton = modal.querySelector(".close-video");
  var lastTrigger = null;

  function isOpen() {
    return modal.getAttribute("aria-hidden") === "false";
  }

  function getFocusable() {
    var selector = 'a[href], button:not([disabled]), video[controls], [tabindex]:not([tabindex="-1"])';
    return Array.prototype.slice.call(modal.querySelectorAll(selector)).filter(function (el) {
      return !el.hidden;
    });
  }

  function openModal() {
    if (isOpen()) return;
    lastTrigger = document.activeElement && typeof document.activeElement.focus === "function"
      ? document.activeElement
      : openButton;
    modal.hidden = false;
    modal.style.display = "flex";
    modal.setAttribute("aria-hidden", "false");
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
