function generateTableOfContents(contentSelector, tocSelector) {
    const content = document.querySelector(contentSelector);
    const toc = document.querySelector(tocSelector);
    if (!content || !toc) return;

    const headings = content.querySelectorAll('h2, h3');
    if (headings.length === 0) {
        toc.textContent = '';
        return;
    }

    const usedIds = new Set();
    if (typeof document.querySelectorAll === 'function') {
        document.querySelectorAll('[id]').forEach((el) => {
            if (el.id) usedIds.add(el.id);
        });
    }
    headings.forEach((heading) => {
        if (typeof heading.id === 'string' && heading.id.trim()) {
            usedIds.add(heading.id);
        }
    });

    const headingEl = document.createElement('h2');
    headingEl.textContent = 'Table of Contents';

    const list = document.createElement('ul');
    let fallbackIndex = 0;
    headings.forEach((heading) => {
        let id = typeof heading.id === 'string' && heading.id.trim() ? heading.id : '';
        if (!id) {
            do {
                id = `toc-${fallbackIndex}`;
                fallbackIndex++;
            } while (usedIds.has(id));
            heading.id = id;
            usedIds.add(id);
        }
        const level = parseInt(heading.tagName.substring(1), 10);

        const listItem = document.createElement('li');
        listItem.style.marginLeft = `${(level - 2) * 10}px`;

        const link = document.createElement('a');
        const encoded = encodeURIComponent(id);
        link.href = `#${encoded !== id && usedIds.has(encoded) ? id : encoded}`;
        link.textContent = heading.textContent;

        listItem.appendChild(link);
        list.appendChild(listItem);
    });

    toc.textContent = '';
    toc.appendChild(headingEl);
    toc.appendChild(list);
}

if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
        generateTableOfContents('#content', '#toc');
    });
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { generateTableOfContents };
}