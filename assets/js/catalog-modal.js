function initializeReadMore() {
  const contentElements = document.querySelectorAll(".contentdata");
  contentElements.forEach(content => {
    const readMore = content.parentElement?.querySelector(".read-more");

    if (!readMore) return;

    const numberOfLines = getNumberOfLines(content);

    // Only hide the control when the line count is a real measurement.
    if (!Number.isFinite(numberOfLines) || numberOfLines > 3) {
      readMore.style.display = 'inline';
    } else {
      readMore.style.display = 'none';
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initializeReadMore);
} else {
  initializeReadMore();
}

function getNumberOfLines(element) {
  const elementStyle = window.getComputedStyle(element);
  const clone = element.cloneNode(true);
  clone.style.visibility = 'hidden';
  clone.style.position = 'absolute';
  clone.style.overflow = 'visible';
  // The clone is appended to <body>, so carry over the rendered width and
  // typography that the description inherits inside the modal.
  clone.style.width = `${element.getBoundingClientRect().width}px`;
  clone.style.fontSize = elementStyle.fontSize;
  clone.style.lineHeight = elementStyle.lineHeight;
  clone.style.fontFamily = elementStyle.fontFamily;
  clone.style.fontWeight = elementStyle.fontWeight;
  clone.style.fontStyle = elementStyle.fontStyle;
  document.body.appendChild(clone);

  const style = window.getComputedStyle(clone);
  // line-height can compute to "normal", which has no numeric value; estimate it from the font size.
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2;
  const height = clone.clientHeight;

  document.body.removeChild(clone);

  const numberOfLines = Math.round(height / lineHeight);
  return numberOfLines;
}
