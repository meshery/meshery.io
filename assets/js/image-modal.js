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
    // Inject modal HTML
    var wrapper = document.createElement("div");
    wrapper.innerHTML = MODAL_HTML;
    document.body.appendChild(wrapper.firstChild);

    var modal      = document.getElementById("image-modal");
    var modalImg   = document.getElementById("image-modal-img");
    var caption    = document.getElementById("image-modal-caption");
    var closeBtn   = document.getElementById("image-modal-close");
    var backdrop   = document.getElementById("image-modal-backdrop");

    function openModal(src, alt) {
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
    }

    // Close on button, backdrop click, or Escape key
    closeBtn.addEventListener("click", closeModal);
    backdrop.addEventListener("click", closeModal);
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && modal.style.display === "flex") {
        closeModal();
      }
    });

    // ── Intercept image clicks ─────────────────────────────────────────────
    // Target images inside <main> that are wrapped in <a> tags pointing to
    // image files, or standalone <img> tags inside content areas.
    document.addEventListener("click", function (e) {
      var target = e.target;

      // Case 1: <a href="...image..."><img /></a>  — intercept the anchor
      if (target.tagName === "IMG") {
        var parent = target.parentElement;
        if (
          parent &&
          parent.tagName === "A" &&
          /\.(png|jpg|jpeg|gif|svg|webp)(\?.*)?$/i.test(parent.href)
        ) {
          e.preventDefault();
          openModal(parent.href, target.alt);
          return;
        }

        // Case 2: standalone <img> inside main content (not nav/logo/icon)
        var inMain = target.closest("main, .content, .post-content, article");
        var isIcon = target.width < 64 || target.height < 64 ||
                     target.classList.contains("icon") ||
                     target.classList.contains("logo") ||
                     target.classList.contains("avatar");
        if (inMain && !isIcon) {
          openModal(target.src, target.alt);
        }
      }
    });
  });
})();
