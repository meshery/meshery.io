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

// Runs the real installer with an install folder that does not exist, unless
// folderExists is set. allowed says who can create it: 'user', 'sudo' or
// 'nobody'. The sudo stub records its arguments and runs the command with a
// strict umask, as sudoers can ask for. The mkdir stub refuses the install
// folder to everyone else, so the result does not depend on whether the tests
// run as root.
function runInstaller({ allowed = 'user', folderExists = false, sudoUser = '', umask = '022' }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, work] = ['bin', 'work'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const installDir = path.join(root, 'new folder', 'bin');
    if (folderExists) fs.mkdirSync(installDir, { recursive: true });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const sudoLog = path.join(root, 'sudo.log');

    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/sh\nexit 0\n');
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    writeExecutable(
      path.join(bin, 'curl'),
      '#!/bin/bash\nfile=$TEST_ARCHIVE\n[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then cp "$file" "$2"; exit; fi\n  shift\ndone\nexit 1\n'
    );
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');
    writeExecutable(
      path.join(bin, 'sudo'),
      '#!/bin/sh\necho "$*" >> "$TEST_SUDO_LOG"\nexport TEST_RUN_AS=sudo\nif [ "$1" = "-u" ]; then TEST_RUN_AS=user; shift 2; fi\numask 077\nexec "$@"\n'
    );
    writeExecutable(
      path.join(bin, 'mkdir'),
      '#!/bin/bash\nif [[ "$*" == *"$MESHERY_INSTALL_DIR"* && "$TEST_ALLOWED" != "$TEST_RUN_AS" ]]; then\n  echo "mkdir: Permission denied" >&2\n  exit 1\nfi\nPATH=$TEST_PATH exec mkdir "$@"\n'
    );

    const result = spawnSync('bash', ['-c', `umask ${umask}; bash "$0" -n`, installScript], {
      cwd: work,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        SUDO_USER: sudoUser,
        MESHERY_VERSION: 'v1.0.0',
        MESHERY_INSTALL_DIR: installDir,
        TEST_PATH: process.env.PATH,
        TEST_ARCHIVE: archive,
        TEST_ALLOWED: allowed,
        TEST_RUN_AS: 'user',
        TEST_SUDO_LOG: sudoLog
      }
    });

    return {
      status: result.status,
      output: result.stdout + result.stderr,
      installDir,
      installed: fs.existsSync(path.join(installDir, 'mesheryctl')),
      // The permissions of the install folder and of the parent created with it.
      folderModes: [path.dirname(installDir), installDir]
        .filter((dir) => fs.existsSync(dir))
        .map((dir) => fs.statSync(dir).mode & 0o777),
      sudoCalls: fs.existsSync(sudoLog) ? fs.readFileSync(sudoLog, 'utf8').trim().split('\n') : []
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

const options = { skip: process.platform === 'win32' };

test('installer creates a missing install folder without sudo', options, () => {
  const result = runInstaller({ allowed: 'user' });

  assert.equal(result.status, 0, result.output);
  assert.ok(result.installed, result.output);
  assert.deepEqual(result.sudoCalls, []);
});

test('installer creates a missing install folder with sudo when it has to', options, () => {
  const result = runInstaller({ allowed: 'sudo' });

  assert.equal(result.status, 0, result.output);
  assert.ok(result.installed, result.output);
  assert.equal(result.sudoCalls.length, 1, result.sudoCalls.join('\n'));
  assert.match(result.sudoCalls[0], /mkdir -p/);
});

test('installer lets everyone open the folders it creates with sudo', options, () => {
  const result = runInstaller({ allowed: 'sudo', umask: '077' });

  assert.equal(result.status, 0, result.output);
  assert.deepEqual(result.folderModes, [0o755, 0o755]);
});

test('installer run with sudo creates the folder as the user who ran it', options, () => {
  const result = runInstaller({ allowed: 'user', sudoUser: 'alice' });

  assert.equal(result.status, 0, result.output);
  assert.ok(result.installed, result.output);
  assert.deepEqual(result.sudoCalls, [`-u alice mkdir -p ${result.installDir}`]);
});

test('installer says so when it cannot create the install folder', options, () => {
  const result = runInstaller({ allowed: 'nobody' });

  assert.equal(result.status, 1, result.output);
  assert.deepEqual(result.folderModes, []);
  assert.ok(
    result.output.includes(`Unable to create the folder '${result.installDir}'.`),
    result.output
  );
  assert.doesNotMatch(result.output, /Check permissions|mesheryctl installed/);
});

test('installer leaves an existing install folder as it is', options, () => {
  const result = runInstaller({ allowed: 'nobody', folderExists: true });

  assert.equal(result.status, 0, result.output);
  assert.ok(result.installed, result.output);
  assert.deepEqual(result.sudoCalls, []);
});
