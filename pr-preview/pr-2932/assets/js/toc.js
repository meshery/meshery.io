function generateTableOfContents(contentSelector, tocSelector) {
    const content = document.querySelector(contentSelector);
    const toc = document.querySelector(tocSelector);
    if (!content || !toc) return;

    const headings = content.querySelectorAll('h2, h3');
    const headingEl = document.createElement('h2');
    headingEl.textContent = 'Table of Contents';

    const list = document.createElement('ul');
    headings.forEach((heading, index) => {
        const id = `toc-${index}`;
        heading.id = id;
        const level = parseInt(heading.tagName.substring(1), 10);

        const listItem = document.createElement('li');
        listItem.style.marginLeft = `${(level - 2) * 10}px`;

        const link = document.createElement('a');
        link.href = `#${id}`;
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