'use strict';

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const gemfilePath = path.join(__dirname, '..', '..', 'Gemfile');

// The plugins may use any method of the Ruby versions that the Gemfile allows.
// An older Ruby, such as the 2.6 that macOS ships, cannot run them.
//
// Reads one or more quoted constraints, with an optional comment after them:
//   ruby '>= 3.2.2', '< 4.0' # comment
// Other forms, such as `ruby file: '.ruby-version'`, are not supported. They
// throw, so that the tests are never skipped because of a misread requirement.
function requiredRuby(gemfile = fs.readFileSync(gemfilePath, 'utf8')) {
  const match = gemfile.match(/^ruby[ \t]+((['"])[^'"\n]+\2(?:[ \t]*,[ \t]*(['"])[^'"\n]+\3)*)[ \t]*(?:#.*)?\r?$/m);
  if (!match) {
    throw new Error("No supported Ruby requirement in the Gemfile, expected a line like: ruby '>= 3.2.2', '< 4.0'");
  }
  return [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map(([, constraint]) => constraint.trim());
}

// Returns false when the installed Ruby can run the plugins, and otherwise the
// reason to skip, so the result can be used as the `skip` option of a test.
// Only a missing or unsupported Ruby is a reason to skip. Any other failure of
// the check throws.
function rubySkipReason(required = requiredRuby()) {
  const script = `
    supported = Gem::Requirement.new(ARGV).satisfied_by?(Gem::Version.new(RUBY_VERSION))
    print supported ? "supported" : "unsupported", " ", RUBY_VERSION
  `;
  const result = spawnSync('ruby', ['-e', script, ...required], { encoding: 'utf8' });
  const needs = `needs Ruby ${required.join(', ')} (Gemfile)`;
  if (result.error?.code === 'ENOENT') return `${needs}, no Ruby found`;
  if (result.error) throw result.error;

  // Ruby can print warnings to stderr when the check works, so the answer on
  // stdout decides, not an empty stderr.
  const answer = result.stdout.match(/^(supported|unsupported) (\S+)$/);
  if (result.status !== 0 || !answer) {
    throw new Error(`Checking the Ruby version failed with exit code ${result.status}: ${result.stderr || result.stdout}`);
  }
  return answer[1] === 'supported' ? false : `${needs}, found ${answer[2]}`;
}

module.exports = { requiredRuby, rubySkipReason };
