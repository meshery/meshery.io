'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const templatePath = path.join(__dirname, '..', '_includes', 'patterns-filter.html');
const template = fs.readFileSync(templatePath, 'utf8');

test('patterns-filter.html builds filter labels without innerHTML', () => {
  const withoutLineComments = template
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('//'))
    .join('\n');

  assert.ok(
    !withoutLineComments.includes('innerHTML'),
    'Expected active code in _includes/patterns-filter.html not to use innerHTML'
  );
  assert.ok(
    !withoutLineComments.includes('id="logo-dark-light"'),
    'Expected generated filter images not to assign duplicate id="logo-dark-light"'
  );
  assert.ok(
    withoutLineComments.includes('img.className = "logo-dark-light";'),
    'Expected generated filter images to use className = "logo-dark-light"'
  );
  assert.ok(
    withoutLineComments.includes('img.alt = "";'),
    'Expected decorative filter images to set empty alt text'
  );
  assert.ok(
    withoutLineComments.includes('img.setAttribute("data-logo-for-dark", whiteImg ?? colorImg);'),
    'Expected data-logo-for-dark to be set via setAttribute'
  );
  assert.ok(
    withoutLineComments.includes('img.setAttribute("data-logo-for-light", colorImg);'),
    'Expected data-logo-for-light to be set via setAttribute'
  );
  assert.ok(
    withoutLineComments.includes('nameDiv.textContent = cardType[i].replace(/-/g, " ");'),
    'Expected category label text to be set via textContent'
  );
  assert.ok(
    withoutLineComments.includes('nameDiv.textContent = data[i].name.replace(/-/g, " ");'),
    'Expected technology label text to be set via textContent'
  );
  assert.ok(
    withoutLineComments.includes('badgeDiv.textContent = String(count);'),
    'Expected badge count to be set via textContent'
  );
});
