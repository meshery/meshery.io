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

// Runs the real installer against stubs: curl returns a local archive and
// chown only records its arguments, so nothing outside the temp dir changes.
function runInstaller(sudoUser) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, home, installDir, work] = ['bin', 'home', 'target', 'work'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const chownLog = path.join(root, 'chown.log');

    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/sh\nexit 0\n');
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    writeExecutable(
      path.join(bin, 'curl'),
      '#!/bin/bash\nfile=$TEST_ARCHIVE\n[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then cp "$file" "$2"; exit; fi\n  shift\ndone\nexit 1\n'
    );
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\necho "$*" >> "$TEST_CHOWN_LOG"\n');
    fs.chmodSync(home, 0o555);

    const result = spawnSync('bash', [installScript, '-n'], {
      cwd: work,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: home,
        SUDO_USER: sudoUser,
        MESHERY_VERSION: 'v1.0.0',
        MESHERY_INSTALL_DIR: installDir,
        TEST_ARCHIVE: archive,
        TEST_CHOWN_LOG: chownLog
      }
    });

    return {
      status: result.status,
      output: result.stdout + result.stderr,
      binary: path.join(installDir, 'mesheryctl'),
      chownCalls: fs.existsSync(chownLog)
        ? fs.readFileSync(chownLog, 'utf8').trim().split('\n')
        : [],
      homeMode: fs.statSync(home).mode & 0o777
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

for (const [name, sudoUser] of [['with sudo', 'alice'], ['without sudo', '']]) {
  test(
    `installer ${name} changes only the mesheryctl binary, not the home directory`,
    { skip: process.platform === 'win32' },
    () => {
      const result = runInstaller(sudoUser);
      const owner = sudoUser || os.userInfo().username;

      assert.equal(result.status, 0, result.output);
      assert.deepEqual(result.chownCalls, [`${owner} ${result.binary}`]);
      assert.equal(result.homeMode, 0o555);
    }
  );
}
