'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { writeChecksums } = require('./helpers/install-checksums.cjs');

const installScript = path.join(__dirname, '..', 'install');
const skip = process.platform === 'win32';

function writeExecutable(file, content) {
  fs.writeFileSync(file, content, { mode: 0o755 });
}

// Like curl -f, exits 22 when there is no checksums.txt to serve.
const curlStub = `#!/bin/bash
file=$TEST_ARCHIVE
[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums
while [ $# -gt 0 ]; do
  if [ "$1" = "-o" ]; then
    [ -e "$file" ] || exit 22
    cp "$file" "$2"
    exit
  fi
  shift
done
exit 1
`;

// Stands in for sha256sum and shasum, so that the tests do not depend on which of them the
// host has. Logs how it was called and prints the SHA-256 digest of stdin.
const digestStub = `#!/bin/bash
echo "\${0##*/} $*" >> "$TEST_DIGEST_LOG"
exec "$TEST_NODE" -e '
  const digest = require("crypto").createHash("sha256").update(require("fs").readFileSync(0));
  console.log(digest.digest("hex") + "  -");
'
`;

// Read by bash before the installer: hides the commands in TEST_HIDDEN from command -v.
const hideCommands = `command() {
  [[ "$1" == -v && " $TEST_HIDDEN " == *" $2 "* ]] && return 1
  builtin command "$@"
}
`;

// Runs the real installer after change has edited the published checksums file.
function runInstaller({ change = () => {}, hidden = '' } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, installDir, tmp] = ['bin', 'target', 'tmp'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const callLog = path.join(root, 'calls.log');
    const digestLog = path.join(root, 'digest.log');
    const bashEnv = path.join(root, 'bash-env');

    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/bash\necho "$*" >> "$TEST_CALL_LOG"\n');
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    change(`${archive}.checksums`);
    writeExecutable(path.join(bin, 'curl'), curlStub);
    writeExecutable(path.join(bin, 'sha256sum'), digestStub);
    writeExecutable(path.join(bin, 'shasum'), digestStub);
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');
    fs.writeFileSync(bashEnv, hideCommands);

    const result = spawnSync('bash', [installScript, '-p', 'docker'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        TMPDIR: tmp,
        SUDO_USER: '',
        MESHERY_VERSION: 'v1.0.0',
        MESHERY_INSTALL_DIR: installDir,
        BASH_ENV: bashEnv,
        TEST_ARCHIVE: archive,
        TEST_CALL_LOG: callLog,
        TEST_DIGEST_LOG: digestLog,
        TEST_NODE: process.execPath,
        TEST_HIDDEN: hidden
      }
    });

    return {
      status: result.status,
      stdout: result.stdout,
      stderr: result.stderr,
      installed: fs.readdirSync(installDir),
      started: fs.existsSync(callLog),
      digestCall: fs.existsSync(digestLog) ? fs.readFileSync(digestLog, 'utf8').trim() : '',
      tmpEntries: fs.readdirSync(tmp)
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const replaceIn = (pattern, replacement) => (file) =>
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(pattern, replacement));

const wrongDigest = replaceIn(/^[0-9a-f]{64}/gm, '0'.repeat(64));

for (const [name, options, expectedError] of [
  [
    'the digest does not match',
    { change: wrongDigest },
    /Checksum mismatch for 'mesheryctl_1\.0\.0_/
  ],
  [
    'the digest does not match, using shasum',
    { change: wrongDigest, hidden: 'sha256sum' },
    /Checksum mismatch for 'mesheryctl_1\.0\.0_/
  ],
  [
    'checksums.txt cannot be downloaded',
    { change: fs.unlinkSync },
    /Unable to download '.*checksums\.txt'/
  ],
  [
    'checksums.txt does not list the archive',
    { change: replaceIn(/\.tar\.gz$/gm, '.tar.gz.sbom') },
    /it is not listed in .*checksums\.txt/
  ]
]) {
  test(`installer installs nothing when ${name}`, { skip }, () => {
    const result = runInstaller(options);

    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, expectedError);
    assert.doesNotMatch(result.stdout, /Extracting/);
    assert.deepEqual(result.installed, []);
    assert.equal(result.started, false);
    assert.deepEqual(result.tmpEntries, []);
  });
}

for (const [name, hidden, expectedCall] of [
  ['sha256sum', '', 'sha256sum'],
  ['shasum', 'sha256sum', 'shasum -a 256']
]) {
  test(`installer verifies the archive with ${name}`, { skip }, () => {
    const result = runInstaller({ hidden });

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Checksum of 'mesheryctl_1\.0\.0_.*' verified/);
    assert.equal(result.digestCall, expectedCall);
    assert.deepEqual(result.installed, ['mesheryctl']);
    assert.equal(result.started, true);
  });
}

test('installer warns and continues when no digest tool is installed', { skip }, () => {
  const result = runInstaller({
    change: wrongDigest,
    hidden: 'sha256sum shasum'
  });

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /WARNING: Neither 'sha256sum' nor 'shasum' is installed/);
  assert.doesNotMatch(result.stdout, /verified/);
  assert.equal(result.digestCall, '');
  assert.deepEqual(result.installed, ['mesheryctl']);
});
