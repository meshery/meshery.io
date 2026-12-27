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

// Like mesheryctl, refuses to create a context that already exists, and starts
// Meshery with the adapters of the current one.
const mesheryctlStub = `#!/bin/bash
echo "$*" >> "$TEST_CALL_LOG"
if [ "$1 $2 $3" = "system context create" ]; then
  if [ -e "$HOME/context" ]; then
    echo "Error: a context with same name already exists" >&2
    exit 1
  fi
  echo "$*" > "$HOME/context"
fi
`;

// Like curl, prints an HTTP error page and exits 0 unless -f is given, in which
// case it prints nothing and exits 22.
const curlStub = `#!/bin/bash
fail=false
output=
url=
while [ $# -gt 0 ]; do
  case "$1" in
    -o) output=$2; shift ;;
    --fail) fail=true ;;
    --*) ;;
    -*f*) fail=true ;;
    http*) url=$1 ;;
  esac
  shift
done
echo "$url" >> "$TEST_CURL_LOG"
if [ -n "$output" ]; then
  case "$url" in
    */checksums.txt) cp "$TEST_ARCHIVE.checksums" "$output" ;;
    *) cp "$TEST_ARCHIVE" "$output" ;;
  esac
elif [ "$TEST_LOOKUP" = error ]; then
  [ "$fail" = true ] && exit 22
  echo "<html><title>503 Service Unavailable</title></html>"
else
  echo "v1.2.3"
fi
`;

// Runs the real installer once per entry in runs, against the same home
// directory, so that a later run sees the context made by an earlier one.
function runInstaller(runs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, home, installDir, work] = ['bin', 'home', 'custom dir', 'work'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');

    writeExecutable(path.join(root, 'mesheryctl'), mesheryctlStub);
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeExecutable(path.join(bin, 'curl'), curlStub);
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');

    return runs.map(({ adapters = '', version = 'v1.0.0', lookup = 'ok' }, index) => {
      const callLog = path.join(root, `calls-${index}.log`);
      const curlLog = path.join(root, `curl-${index}.log`);
      writeChecksums(archive, (version || 'v1.2.3').slice(1));
      const readLines = (file) =>
        fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];

      const result = spawnSync('bash', [installScript, '-p', 'docker'], {
        cwd: work,
        encoding: 'utf8',
        env: {
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          HOME: home,
          SUDO_USER: '',
          ADAPTERS: adapters,
          MESHERY_VERSION: version,
          MESHERY_INSTALL_DIR: installDir,
          TEST_ARCHIVE: archive,
          TEST_CALL_LOG: callLog,
          TEST_CURL_LOG: curlLog,
          TEST_LOOKUP: lookup
        }
      });

      return {
        status: result.status,
        stdout: result.stdout,
        stderr: result.stderr,
        calls: readLines(callLog),
        urls: readLines(curlLog),
        mesheryctl: path.join(installDir, 'mesheryctl')
      };
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const startCall = 'system start --yes --platform docker';

test('installer stops when the adapter context cannot be created', { skip }, () => {
  const [first, second] = runInstaller([{ adapters: 'istio' }, { adapters: 'istio linkerd' }]);

  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(first.calls, [
    'system context create custom -s -a meshery-istio --yes',
    startCall
  ]);

  assert.equal(second.status, 1, second.stdout + second.stderr);
  assert.deepEqual(second.calls, [
    'system context create custom -s -a meshery-istio -a meshery-linkerd --yes'
  ]);
  assert.doesNotMatch(second.stdout, /Starting Meshery/);
  assert.match(second.stderr, /Unable to create the 'custom' context/);
  assert.match(second.stderr, /If this failed because a 'custom' context already exists, delete it/);
  assert.ok(
    second.stderr.includes(`"${second.mesheryctl}" system context delete custom`),
    second.stderr
  );
});

test('installer without ADAPTERS still starts an existing context', { skip }, () => {
  const [, second] = runInstaller([{ adapters: 'istio' }, {}]);

  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(second.calls, [startCall]);
});

test('installer stops when the version lookup returns an HTTP error', { skip }, () => {
  const [result] = runInstaller([{ version: '', lookup: 'error' }]);

  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /Unable to get latest mesheryctl version/);
  assert.doesNotMatch(result.stdout, /<html>/);
  assert.equal(result.urls.length, 1, `nothing should be downloaded: ${result.urls}`);
  assert.deepEqual(result.calls, []);
});

test('installer downloads the version returned by the lookup', { skip }, () => {
  const [result] = runInstaller([{ version: '' }]);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.urls[1], /\/download\/v1\.2\.3\/mesheryctl_1\.2\.3_/);
  assert.deepEqual(result.calls, [startCall]);
});
