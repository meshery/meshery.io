'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { requiredRuby, rubySkipReason } = require('./helpers/ruby-version.cjs');

const noRuby = spawnSync('ruby', ['-v']).error ? 'no Ruby found' : false;

test('the Ruby requirement is read from the supported Gemfile forms', () => {
  const read = (line) => requiredRuby(`source 'https://rubygems.org'\n\n${line}\n\ngem 'jekyll', '4.4.1'\n`);

  assert.deepEqual(read("ruby '>= 3.2.2'"), ['>= 3.2.2']);
  assert.deepEqual(read('ruby "~> 3.4"'), ['~> 3.4']);
  assert.deepEqual(read("ruby '>= 3.2.2', '< 4.0'"), ['>= 3.2.2', '< 4.0']);
  assert.deepEqual(read("ruby '>= 3.2.2' # same as in CI"), ['>= 3.2.2']);
});

test('a missing or unsupported Gemfile form throws instead of skipping the tests', () => {
  for (const line of ['', "# ruby '>= 3.2.2'", "ruby file: '.ruby-version'", "ruby '3.4.1', engine: 'jruby'"]) {
    assert.throws(() => requiredRuby(`${line}\ngem 'jekyll', '4.4.1'\n`), /No supported Ruby requirement/, line);
  }
});

test('only a Ruby version that does not match is a reason to skip', { skip: noRuby }, () => {
  assert.equal(rubySkipReason(['>= 1.0', '< 99']), false);
  assert.match(rubySkipReason(['>= 1.0', '>= 99']), /^needs Ruby >= 1\.0, >= 99 \(Gemfile\), found \d+\.\d+\.\d+$/);
  assert.throws(() => rubySkipReason(['not a version']), /Checking the Ruby version failed[\s\S]*not a version/);
});

test('a missing Ruby is a reason to skip', (t) => {
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'no-ruby-'));
  const originalPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = originalPath;
    fs.rmdirSync(emptyDir);
  });
  process.env.PATH = emptyDir;

  assert.equal(rubySkipReason(['>= 3.2.2']), 'needs Ruby >= 3.2.2 (Gemfile), no Ruby found');
});
