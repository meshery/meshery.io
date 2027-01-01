'use strict';

const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { writeChecksums } = require('./helpers/install-checksums.cjs');

const installScript = path.join(__dirname, '..', 'install');

function writeExecutable(file, content) {
  fs.writeFileSync(file, content, { mode: 0o755 });
}

// A mesheryctl stand-in that only records which copy ran and its arguments.
function mesheryctlStub(label) {
  return `#!/bin/sh\necho "${label} $*" >> "$TEST_CALL_LOG"\n`;
}

// Runs the real installer with stubbed commands and a custom install directory
// that is not on PATH. The bin directory comes first on PATH and always holds
// a mesheryctl, so a regression can never start a real one: it stands in for
// an older version, or fails like a missing command (exit code 127).
function runInstaller({ olderCopyOnPath, adapters = '' }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, installDir, work] = ['bin', 'custom dir', 'work'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const callLog = path.join(root, 'calls.log');

    writeExecutable(path.join(root, 'mesheryctl'), mesheryctlStub('installed'));
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    writeExecutable(
      path.join(bin, 'curl'),
      '#!/bin/bash\nfile=$TEST_ARCHIVE\n[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then cp "$file" "$2"; exit; fi\n  shift\ndone\nexit 1\n'
    );
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');
    writeExecutable(
      path.join(bin, 'mesheryctl'),
      olderCopyOnPath ? mesheryctlStub('older') : '#!/bin/sh\nexit 127\n'
    );

    const result = spawnSync('bash', [installScript, '-p', 'docker'], {
      cwd: work,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        SUDO_USER: '',
        ADAPTERS: adapters,
        MESHERY_VERSION: 'v1.0.0',
        MESHERY_INSTALL_DIR: installDir,
        TEST_ARCHIVE: archive,
        TEST_CALL_LOG: callLog
      }
    });

    return {
      status: result.status,
      output: result.stdout + result.stderr,
      calls: fs.existsSync(callLog) ? fs.readFileSync(callLog, 'utf8').trim().split('\n') : []
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const startCall = 'installed system start --yes --platform docker';

for (const [name, options, expectedCalls] of [
  ['when no other copy is available', { olderCopyOnPath: false }, [startCall]],
  ['when an older copy is on PATH', { olderCopyOnPath: true }, [startCall]],
  [
    'to create the adapter context',
    { olderCopyOnPath: true, adapters: 'istio' },
    ['installed system context create custom -s -a meshery-istio --yes', startCall]
  ]
]) {
  test(
    `installer runs the mesheryctl it installed ${name}`,
    { skip: process.platform === 'win32' },
    () => {
      const result = runInstaller(options);

      assert.equal(result.status, 0, result.output);
      assert.deepEqual(result.calls, expectedCalls);
    }
  );
}
