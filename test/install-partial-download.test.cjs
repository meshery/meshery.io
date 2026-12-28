'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const installScript = path.join(__dirname, '..', 'install');
const skip = process.platform === 'win32';

function writeExecutable(file, content) {
  fs.writeFileSync(file, content, { mode: 0o755 });
}

// Serves the release archive, and the checksums.txt published next to it if it is asked for.
const curlStub = `#!/bin/bash
echo "$*" >> "$TEST_CURL_LOG"
file=$TEST_ARCHIVE
[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums
while [ $# -gt 0 ]; do
  if [ "$1" = "-o" ]; then cp "$file" "$2"; exit; fi
  shift
done
echo "v1.0.0"
`;

// Pipes each script into bash, the way "curl -L https://meshery.io/install | bash -"
// does, and passes what it did to check. args and env choose how the platform is given.
function pipeIntoBash(scripts, check, { args = ['-'], env = { PLATFORM: 'docker' } } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const bin = path.join(root, 'bin');
    const archive = path.join(root, 'mesheryctl.tar.gz');

    fs.mkdirSync(bin);
    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/bash\necho "$*" >> "$TEST_CALL_LOG"\n');
    execFileSync('tar', ['-czf', 'mesheryctl.tar.gz', 'mesheryctl'], { cwd: root });
    const digest = createHash('sha256').update(fs.readFileSync(archive)).digest('hex');
    const checksums = ['Darwin_arm64', 'Darwin_x86_64', 'Linux_arm64', 'Linux_x86_64'].map(
      (platform) => `${digest}  mesheryctl_1.0.0_${platform}.tar.gz\n`
    );
    fs.writeFileSync(`${archive}.checksums`, checksums.join(''));
    writeExecutable(path.join(bin, 'curl'), curlStub);
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');

    scripts.forEach((script, index) => {
      const run = path.join(root, `run-${index}`);
      const [home, installDir, tmp] = ['home', 'target', 'tmp'].map((name) => {
        const dir = path.join(run, name);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
      });
      const callLog = path.join(run, 'calls.log');
      const curlLog = path.join(run, 'curl.log');
      const readLines = (file) =>
        fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n') : [];

      const result = spawnSync('bash', args, {
        cwd: run,
        encoding: 'utf8',
        input: script,
        env: {
          PATH: `${bin}${path.delimiter}${process.env.PATH}`,
          HOME: home,
          TMPDIR: tmp,
          SUDO_USER: '',
          MESHERY_INSTALL_DIR: installDir,
          TEST_ARCHIVE: archive,
          TEST_CALL_LOG: callLog,
          TEST_CURL_LOG: curlLog,
          ...env
        }
      });

      check(
        {
          status: result.status,
          stdout: result.stdout,
          stderr: result.stderr,
          downloads: readLines(curlLog),
          installed: fs.readdirSync(installDir),
          calls: readLines(callLog),
          tmpEntries: fs.readdirSync(tmp)
        },
        index
      );
    });
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('installer runs nothing when its own download stops early', { skip }, () => {
  const lines = fs.readFileSync(installScript, 'utf8').trimEnd().split('\n');
  const cuts = lines.slice(0, -1).map((_, index) => `${lines.slice(0, index + 1).join('\n')}\n`);

  pipeIntoBash(cuts, (result, index) => {
    const cut = `cut after line ${index + 1}`;

    assert.ok(result.status > 0, `${cut}: exit status ${result.status}`);
    assert.equal(result.stdout, '', cut);
    assert.deepEqual(result.downloads, [], cut);
    assert.deepEqual(result.installed, [], cut);
    assert.deepEqual(result.calls, [], cut);
    assert.deepEqual(result.tmpEntries, [], cut);
  });
});

function assertInstalledAndStarted(result) {
  assert.equal(result.status, 0, result.stderr);
  // Not an exact count, so that the installer can download other files as well.
  for (const url of [/\/project\/releases\/latest/, /\/mesheryctl_1\.0\.0_\w+\.tar\.gz/]) {
    assert.ok(
      result.downloads.some((download) => url.test(download)),
      `no download matches ${url}: ${result.downloads.join(', ')}`
    );
  }
  assert.deepEqual(result.installed, ['mesheryctl']);
  assert.deepEqual(result.calls, ['system start --yes --platform docker']);
  assert.deepEqual(result.tmpEntries, []);
}

test('installer piped into bash in full installs and starts Meshery', { skip }, () => {
  const script = fs.readFileSync(installScript, 'utf8');

  // The second script lacks only the final newline, so nothing is missing from it.
  pipeIntoBash([script, script.trimEnd()], assertInstalledAndStarted);
});

// "curl -L https://meshery.io/install | bash -s -- -p docker"
test('installer piped into bash reads the platform from its arguments', { skip }, () => {
  const script = fs.readFileSync(installScript, 'utf8');

  pipeIntoBash([script], assertInstalledAndStarted, {
    args: ['-s', '--', '-p', 'docker'],
    env: {}
  });
});
