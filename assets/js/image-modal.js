/**
 * image-modal.js
 * Opens a lightbox modal when clicking on content images,
 * instead of redirecting to a new tab.
 *
 * Fixes: https://github.com/meshery/meshery.io/issues/3055
 */

(function () {
  "use strict";

  // ── Modal markup ──────────────────────────────────────────────────────────
  var MODAL_HTML =
    '<div id="image-modal" role="dialog" aria-modal="true" aria-label="Image viewer" tabindex="-1">' +
      '<div id="image-modal-backdrop"></div>' +
      '<div id="image-modal-content">' +
        '<button id="image-modal-close" aria-label="Close image">&times;</button>' +
        '<img id="image-modal-img" src="" alt="" />' +
        '<p id="image-modal-caption"></p>' +
      '</div>' +
    '</div>';

  // ── Inject modal + styles on DOMContentLoaded ─────────────────────────────
  document.addEventListener("DOMContentLoaded", function () {
    var wrapper = document.createElement("div");
    wrapper.innerHTML = MODAL_HTML;
    document.body.appendChild(wrapper.firstChild);

    var modal      = document.getElementById("image-modal");
    var modalImg   = document.getElementById("image-modal-img");
    var caption    = document.getElementById("image-modal-caption");
    var closeBtn   = document.getElementById("image-modal-close");
    var backdrop   = document.getElementById("image-modal-backdrop");

    // Track the element that had focus before the modal opened so we can restore it
    var previousFocus = null;

    function openModal(src, alt) {
      previousFocus = document.activeElement;
      modalImg.src = src;
      modalImg.alt = alt || "";
      caption.textContent = alt || "";
      caption.style.display = alt ? "block" : "none";
      modal.style.display = "flex";
      modal.focus();
      document.body.style.overflow = "hidden";
    }

    function closeModal() {
      modal.style.display = "none";
      modalImg.src = "";
      document.body.style.overflow = "";
      // Restore focus to the element that triggered the modal (fix 3: restore focus)
      if (previousFocus && previousFocus.focus) {
        previousFocus.focus();
      }
      previousFocus = null;
    }

    // ── Focus trap inside the open modal (fix 4) ──────────────────────────
    modal.addEventListener("keydown", function (e) {
      if (modal.style.display !== "flex") return;
      var focusable = modal.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      );
      var first = focusable[0];
      var last  = focusable[focusable.length - 1];
      if (e.key === "Tab") {
        if (e.shiftKey) {
          if (document.activeElement === first) { e.preventDefault(); last.focus(); }
        } else {
          if (document.activeElement === last)  { e.preventDefault(); first.focus(); }
        }
      }
    });

    // Close on button, backdrop click, or Escape key
    closeBtn.addEventListener("click", closeModal);
    backdrop.addEventListener("click", closeModal);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.style.display === "flex") {
        closeModal();
      }
    });

    // ── Helper: should this image be excluded from the lightbox? ──────────
    function isExcluded(img) {
      return (
        img.width < 64 || img.height < 64 ||
        img.classList.contains("icon") ||
        img.classList.contains("logo") ||
        img.classList.contains("avatar")
      );
    }

    // ── Intercept image clicks ─────────────────────────────────────────────
    document.addEventListener("click", function (e) {
      var target = e.target;
      if (target.tagName !== "IMG") return;

      // fix 2: apply exclusions first, before any branch
      if (isExcluded(target)) return;

      var parent = target.parentElement;

      // fix 5/6: skip anchors that already have data-fancybox or a non-image href destination
      var isImageAnchor = (
        parent &&
        parent.tagName === "A" &&
        /\.(png|jpg|jpeg|gif|svg|webp)(\?.*)?$/i.test(parent.href) &&
        !parent.dataset.fancybox
      );

      // Case 1: <a href="...image..."><img /></a>  — intercept the anchor
      if (isImageAnchor) {
        e.preventDefault();
        openModal(parent.href, target.alt);
        return;
      }

      // Case 2: standalone <img> inside main content
      var inMain = target.closest("main, .content, .post-content, article");
      if (inMain) {
        openModal(target.src, target.alt);
      }
    });

    // fix 1: handle keyboard activation (Enter/Space) on <a><img></a> links
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var el = document.activeElement;
      if (!el) return;

      // Focused element is an anchor wrapping an image
      if (
        el.tagName === "A" &&
        /\.(png|jpg|jpeg|gif|svg|webp)(\?.*)?$/i.test(el.href) &&
        !el.dataset.fancybox
      ) {
        var img = el.querySelector("img");
        if (img && !isExcluded(img)) {
          e.preventDefault();
          openModal(el.href, img.alt);
        }
      }
    });
  });
})();
