'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// The plugins may use any method of the Ruby versions that the Gemfile allows.
// An older Ruby, such as the 2.6 that macOS ships, cannot run them.
function requiredRuby() {
  const gemfile = fs.readFileSync(path.join(__dirname, '..', '..', 'Gemfile'), 'utf8');
  const match = gemfile.match(/^ruby\s+(['"])(.+?)\1\s*$/m);
  if (!match) throw new Error('No Ruby version requirement found in the Gemfile');
  return match[2];
}

// Returns false when the installed Ruby can run the plugins, and otherwise the
// reason to skip, so the result can be used as the `skip` option of a test.
function rubySkipReason() {
  const required = requiredRuby();
  const script =
    'print RUBY_VERSION; exit Gem::Requirement.new(ARGV[0]).satisfied_by?(Gem::Version.new(RUBY_VERSION))';
  const result = spawnSync('ruby', ['-e', script, required], { encoding: 'utf8' });
  if (result.status === 0) return false;
  const found = result.stdout ? `found ${result.stdout}` : 'no working Ruby found';
  return `needs Ruby ${required} (Gemfile), ${found}`;
}

module.exports = { rubySkipReason };
