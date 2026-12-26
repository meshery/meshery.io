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

function runInstaller(curlScript) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meshery-install-'));
  try {
    const [bin, installDir, tmp, work] = ['bin', 'target', 'tmp', 'work'].map((name) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir);
      return dir;
    });
    const archive = path.join(root, 'mesheryctl.tar.gz');
    const existingTarball = path.join(work, 'meshery.tar.gz');

    fs.writeFileSync(existingTarball, 'existing file\n');
    writeExecutable(path.join(root, 'mesheryctl'), '#!/bin/sh\nexit 0\n');
    execFileSync('tar', ['-czf', archive, '-C', root, 'mesheryctl']);
    writeChecksums(archive);
    writeExecutable(path.join(bin, 'curl'), curlScript);
    writeExecutable(path.join(bin, 'chown'), '#!/bin/sh\nexit 0\n');

    const result = spawnSync('bash', [installScript, '-n'], {
      cwd: work,
      encoding: 'utf8',
      env: {
        PATH: `${bin}${path.delimiter}${process.env.PATH}`,
        HOME: root,
        TMPDIR: tmp,
        SUDO_USER: '',
        MESHERY_VERSION: 'v1.0.0',
        MESHERY_INSTALL_DIR: installDir,
        TEST_ARCHIVE: archive
      }
    });

    return {
      status: result.status,
      output: result.stdout + result.stderr,
      existingTarballContent: fs.existsSync(existingTarball)
        ? fs.readFileSync(existingTarball, 'utf8')
        : null,
      tmpEntries: fs.readdirSync(tmp),
      workEntries: fs.readdirSync(work),
      installedBinaryExists: fs.existsSync(path.join(installDir, 'mesheryctl'))
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

for (const [name, curlScript, expectedStatus, expectedBinary] of [
  ['when curl fails', '#!/bin/bash\nexit 7\n', 1, false],
  [
    'when the downloaded archive is invalid',
    '#!/bin/bash\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then printf "not a tarball" > "$2"; exit 0; fi\n  shift\ndone\nexit 1\n',
    1,
    false
  ],
  [
    'when installation succeeds',
    '#!/bin/bash\nfile=$TEST_ARCHIVE\n[[ "$*" == *checksums.txt* ]] && file=$TEST_ARCHIVE.checksums\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then cp "$file" "$2"; exit 0; fi\n  shift\ndone\nexit 1\n',
    0,
    true
  ]
]) {
  test(
    `installer preserves existing meshery.tar.gz in working directory ${name}`,
    { skip: process.platform === 'win32' },
    () => {
      const result = runInstaller(curlScript);

      assert.equal(result.status, expectedStatus, result.output);
      assert.equal(result.existingTarballContent, 'existing file\n');
      assert.deepEqual(result.tmpEntries, []);
      assert.deepEqual(result.workEntries, ['meshery.tar.gz']);
      assert.equal(result.installedBinaryExists, expectedBinary);
    }
  );
}
