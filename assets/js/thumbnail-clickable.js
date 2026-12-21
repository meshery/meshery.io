const FALLBACK_IMAGE_URL = "/assets/images/patterns/service-mesh.svg";

function warnBlockedImageUrl(url) {
  if (typeof console !== "undefined" && typeof console.warn === "function") {
    console.warn("Blocked unsafe image URL:", url);
  }
}

function hasControlOrBackslash(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true;
  }
  return false;
}

function sanitizeImageUrl(url) {
  if (typeof url !== "string") return FALLBACK_IMAGE_URL;
  const trimmed = url.trim();
  if (!trimmed || hasControlOrBackslash(trimmed)) {
    if (trimmed) warnBlockedImageUrl(trimmed);
    return FALLBACK_IMAGE_URL;
  }
  if (trimmed.startsWith("/")) {
    if (trimmed[1] === "/" || trimmed[1] === "\\") {
      warnBlockedImageUrl(trimmed);
      return FALLBACK_IMAGE_URL;
    }
    return trimmed;
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    const lc = trimmed.toLowerCase();
    if (!lc.startsWith("https://") && !lc.startsWith("http://")) {
      warnBlockedImageUrl(trimmed);
      return FALLBACK_IMAGE_URL;
    }
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        return trimmed;
      }
    } catch {
      warnBlockedImageUrl(trimmed);
      return FALLBACK_IMAGE_URL;
    }
    warnBlockedImageUrl(trimmed);
    return FALLBACK_IMAGE_URL;
  }
  try {
    if (new URL(trimmed, "https://meshery.invalid/").origin === "https://meshery.invalid") {
      return trimmed;
    }
  } catch {
    warnBlockedImageUrl(trimmed);
    return FALLBACK_IMAGE_URL;
  }
  warnBlockedImageUrl(trimmed);
  return FALLBACK_IMAGE_URL;
}

function toggleFullScreenImage(patternId, patternType) {
  if (!patternId) return;
  const idKey = encodeURIComponent(String(patternId));
  var fullScreenContainer = document.getElementById(
    `fullScreenImageContainer${idKey}`
  );

  if (!fullScreenContainer) {
    var previousOverflow =
      document.body && document.body.style ? document.body.style.overflow || "" : "";
    createFullScreenContainer(patternId, patternType, idKey, previousOverflow);
    if (document.body && document.body.style) {
      document.body.style.overflow = "hidden";
    }
  } else {
    fullScreenContainer.click();
  }
}

function createFullScreenContainer(patternId, patternType, idKey, previousOverflow){
  var previousActiveElement =
    document.activeElement && typeof document.activeElement.focus === "function"
      ? document.activeElement
      : null;
  var suspendedModals = [];
  if (typeof document.querySelectorAll === "function") {
    var dialogs = document.querySelectorAll(".modal-window");
    for (var i = 0; i < dialogs.length; i += 1) {
      var dialog = dialogs[i];
      var isOpen =
        (dialog.classList && dialog.classList.contains("is-open")) ||
        (dialog.style && dialog.style.visibility === "visible");
      if (!isOpen) continue;
      suspendedModals.push({
        el: dialog,
        hadInert: typeof dialog.hasAttribute === "function" ? dialog.hasAttribute("inert") : false,
        prevAriaHidden: typeof dialog.getAttribute === "function" ? dialog.getAttribute("aria-hidden") : null,
      });
      if (typeof dialog.setAttribute === "function") {
        dialog.setAttribute("inert", "");
        dialog.setAttribute("aria-hidden", "true");
      }
    }
  }

  var safeKey = idKey || encodeURIComponent(String(patternId || ""));
  var fullScreenContainer = document.createElement("div");
  fullScreenContainer.id = `fullScreenImageContainer${safeKey}`;
  fullScreenContainer.className = "fullscreen-image-overlay";
  if (typeof fullScreenContainer.setAttribute === "function") {
    fullScreenContainer.setAttribute("data-fullscreen-image", "true");
    fullScreenContainer.setAttribute("role", "dialog");
    fullScreenContainer.setAttribute("aria-modal", "true");
    fullScreenContainer.setAttribute("aria-label", "Full screen image preview");
    fullScreenContainer.setAttribute("tabindex", "-1");
  }
  fullScreenContainer.style.position = "fixed";
  fullScreenContainer.style.top = "0";
  fullScreenContainer.style.left = "0";
  fullScreenContainer.style.width = "100%";
  fullScreenContainer.style.height = "100%";
  fullScreenContainer.style.backgroundColor = "rgba(0, 0, 0, 0.8)";
  fullScreenContainer.style.zIndex = "9999";
  fullScreenContainer.style.backdropFilter = "blur(10px)";
  fullScreenContainer.style.display = "flex";
  fullScreenContainer.style.alignItems = "center";
  fullScreenContainer.style.justifyContent = "center";

  var fullScreenImage = document.createElement("img");
  fullScreenImage.id = `fullScreenImage${safeKey}`;
  fullScreenImage.className = "image-class";
  fullScreenImage.alt = "Full Screen Image";
  switch(patternType) {
    case 'model':
    case 'extension':
      fullScreenImage.src = sanitizeImageUrl(patternId);
      break;
    default:
      fullScreenImage.src =
      "https://cdn.jsdelivr.net/gh/meshery-extensions/meshery-extensions-packages@master/action-assets/design-assets/" +
      encodeURIComponent(String(patternId)) +
      ".png";
      break;
  }

  fullScreenImage.onerror = function () {
    this.onerror = null;
    this.src = FALLBACK_IMAGE_URL;
  };
  fullScreenImage.loading = "lazy";
  fullScreenImage.decoding = "async";
  fullScreenImage.style.maxHeight = "75vh";  
  fullScreenImage.style.maxWidth = "75vw";   

  fullScreenContainer.appendChild(fullScreenImage);

  document.body.appendChild(fullScreenContainer);
  if (typeof fullScreenContainer.focus === "function") {
    fullScreenContainer.focus();
  }

function closeFullScreen() {
  if (document.body.contains(fullScreenContainer)) {
    document.body.removeChild(fullScreenContainer);
    for (var j = 0; j < suspendedModals.length; j += 1) {
      var entry = suspendedModals[j];
      if (!entry.hadInert && typeof entry.el.removeAttribute === "function") {
        entry.el.removeAttribute("inert");
      }
      if (entry.prevAriaHidden === null) {
        if (typeof entry.el.removeAttribute === "function") {
          entry.el.removeAttribute("aria-hidden");
        }
      } else if (typeof entry.el.setAttribute === "function") {
        entry.el.setAttribute("aria-hidden", entry.prevAriaHidden);
      }
    }
    suspendedModals = [];
    if (document.body.style) {
      document.body.style.overflow = previousOverflow || "";
    }
    document.removeEventListener("keydown", handlePreviewKeydown, true);
    if (previousActiveElement && typeof previousActiveElement.focus === "function") {
      previousActiveElement.focus();
    }
  }
}

function stopEvent(event) {
  if (typeof event.preventDefault === "function") {
    event.preventDefault();
  }
  if (typeof event.stopImmediatePropagation === "function") {
    event.stopImmediatePropagation();
  } else if (typeof event.stopPropagation === "function") {
    event.stopPropagation();
  }
}

function handlePreviewKeydown(event) {
  if (!event) return;
  if (event.key === "Escape" || event.key === "Esc") {
    stopEvent(event);
    closeFullScreen();
  } else if (event.key === "Tab") {
    stopEvent(event);
    if (typeof fullScreenContainer.focus === "function") {
      fullScreenContainer.focus();
    }
  } else if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
    stopEvent(event);
    closeFullScreen();
  }
}

document.addEventListener("keydown", handlePreviewKeydown, true);
fullScreenContainer.onclick = closeFullScreen;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { toggleFullScreenImage, sanitizeImageUrl };
}
