function initCatalogReadMore() {
  const contentElements = document.querySelectorAll(".contentdata");
  contentElements.forEach(content => {
    const readMore = content.parentElement && content.parentElement.querySelector(".read-more");

    if (!readMore) return;

    const numberOfLines = getNumberOfLines(content);

    if (numberOfLines > 3) {
      readMore.style.display = 'inline';
    } else {
      readMore.style.display = 'none';
    }
  });
}

if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initCatalogReadMore);
  } else {
    initCatalogReadMore();
  }
}

function getNumberOfLines(element) {
  const clone = element.cloneNode(true);
  clone.style.visibility = 'hidden';
  clone.style.position = 'absolute';
  clone.style.overflow = 'visible';
  document.body.appendChild(clone);

  const computed = window.getComputedStyle(clone);
  let lineHeight = parseFloat(computed.lineHeight);
  if (!Number.isFinite(lineHeight) || lineHeight <= 0) {
    const fontSize = parseFloat(computed.fontSize);
    lineHeight = Number.isFinite(fontSize) && fontSize > 0 ? fontSize * 1.2 : 1;
  }
  const height = clone.clientHeight;

  document.body.removeChild(clone);

  return Math.round(height / lineHeight);
}
