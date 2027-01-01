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
const releaseUrl = 'https://github.com/meshery/meshery/releases/download/v1.0.0';

function writeExecutable(file, content) {
  fs.writeFileSync(file, content, { mode: 0o755 });
}

// Logs the URL. Answers the version lookup, and serves only the files that checksums.txt
// lists. Like curl -L, it saves GitHub's "Not Found" page for any other file and exits 0.
const curlStub = `#!/bin/bash
for arg in "$@"; do [[ "$arg" == https://* ]] && url=$arg; done
echo "$url" >> "$TEST_CURL_LOG"
[[ "$url" == */releases/latest ]] && { echo v1.0.0; exit; }
while [ "$1" != "-o" ]; do shift; done
if [[ "$url" == */checksums.txt ]]; then cp "$TEST_ARCHIVE.checksums" "$2"
elif grep -q "  \${url##*/}$" "$TEST_ARCHIVE.checksums"; then cp "$TEST_ARCHIVE" "$2"
else echo "Not Found" > "$2"
fi
`;

const unameStub = `#!/bin/sh
if [ "$1" = "-m" ]; then echo "$TEST_MACHINE"; else echo "$TEST_SYSTEM"; fi
`;

// Runs the real installer on a system that reports itself as system and machine.
// detached gives it no terminal, so a prompt fails instead of waiting for an answer.
function runInstaller({
  system = 'Linux',
  machine = 'x86_64',
  version = 'v1.0.0',
  args = ['-n']
}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, installDir] = ['bin', 'target'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const curlLog = path.join(root, 'curl.log');

    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/sh\nexit 0\n');
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    writeExecutable(path.join(bin, 'curl'), curlStub);
    writeExecutable(path.join(bin, 'uname'), unameStub);
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');

    const result = spawnSync('bash', [installScript, ...args], {
      cwd: root,
      encoding: 'utf8',
      detached: true,
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        SUDO_USER: '',
        MESHERY_VERSION: version,
        MESHERY_INSTALL_DIR: installDir,
        TEST_ARCHIVE: archive,
        TEST_CURL_LOG: curlLog,
        TEST_SYSTEM: system,
        TEST_MACHINE: machine
      }
    });

    return {
      status: result.status,
      stderr: result.stderr,
      output: result.stdout + result.stderr,
      requests: fs.existsSync(curlLog) ? fs.readFileSync(curlLog, 'utf8').trim().split('\n') : [],
      installed: fs.readdirSync(installDir)
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

for (const [system, machine, platform] of [
  ['Linux', 'x86_64', 'Linux_x86_64'],
  ['Linux', 'aarch64', 'Linux_arm64'],
  ['Linux', 'armv6l', 'Linux_armv6'],
  ['Linux', 'armv7l', 'Linux_armv6'],
  ['Linux', 'armv8l', 'Linux_armv6'],
  ['Darwin', 'x86_64', 'Darwin_x86_64'],
  ['Darwin', 'arm64', 'Darwin_arm64']
]) {
  test(`installer downloads ${platform} on ${system} ${machine}`, { skip }, () => {
    const result = runInstaller({ system, machine });

    assert.equal(result.status, 0, result.output);
    assert.equal(result.requests[0], `${releaseUrl}/mesheryctl_1.0.0_${platform}.tar.gz`);
    assert.deepEqual(result.installed, ['mesheryctl']);
  });
}

// Without -n, the installer asks for a platform to deploy to. It also asks when -p is invalid.
for (const [system, machine, expectedError, args = []] of [
  ['MINGW64_NT-10.0-22631', 'x86_64', /installation\/mesheryctl\/windows\/scoop/],
  ['MINGW64_NT-10.0-22631', 'x86_64', /installation\/mesheryctl\/windows\/scoop/, ['-p', 'podman']],
  ['MSYS_NT-10.0-22631', 'x86_64', /installation\/mesheryctl\/windows\/scoop/],
  ['CYGWIN_NT-10.0-22631', 'x86_64', /installation\/mesheryctl\/windows\/scoop/],
  ['Linux', 'riscv64', /not available for Linux on riscv64.*Supported platforms: Linux/],
  ['Linux', 'i686', /not available for Linux on i686.*Supported platforms: Linux/],
  ['Linux', 'armv5tel', /not available for Linux on armv5tel.*Supported platforms: Linux/],
  ['Linux', 'armv7b', /not available for Linux on armv7b.*Supported platforms: Linux/],
  ['FreeBSD', 'amd64', /not available for FreeBSD on amd64.*Supported platforms: Linux/]
]) {
  const name = [system, machine, ...args].join(' ');
  test(`installer stops before any prompt or download on ${name}`, { skip }, () => {
    const result = runInstaller({ system, machine, version: '', args });

    assert.equal(result.status, 1, result.output);
    assert.match(result.stderr, expectedError);
    assert.doesNotMatch(result.output, /Enter a (valid )?platform/);
    assert.deepEqual(result.requests, []);
    assert.deepEqual(result.installed, []);
  });
}

for (const version of ['v1.0.0', '1.0.0', 'V1.0.0', '1.0.0-patch1', '']) {
  test(`installer finds the release when MESHERY_VERSION is "${version}"`, { skip }, () => {
    const result = runInstaller({ version });

    assert.equal(result.status, 0, result.output);
    assert.deepEqual(result.requests.slice(-2), [
      `${releaseUrl}/mesheryctl_1.0.0_Linux_x86_64.tar.gz`,
      `${releaseUrl}/checksums.txt`
    ]);
    assert.deepEqual(result.installed, ['mesheryctl']);
  });
}
