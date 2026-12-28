'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');

// Writes a checksums.txt for the archive next to it, as `${archive}.checksums`, for the
// curl stubs to serve. It lists every platform, so the tests run on any of them.
function writeChecksums(archive, version = '1.0.0') {
  const digest = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
  const lines = [
    'Darwin_arm64',
    'Darwin_x86_64',
    'Linux_arm64',
    'Linux_armv6',
    'Linux_x86_64'
  ].map((platform) => `${digest}  mesheryctl_${version}_${platform}.tar.gz\n`);
  fs.writeFileSync(`${archive}.checksums`, lines.join(''));
}

module.exports = { writeChecksums };
