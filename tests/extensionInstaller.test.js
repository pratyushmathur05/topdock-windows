'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const {
  EXTENSION_FILES,
  installExtensionToFolder,
} = require('../src/main/extensionInstaller');

test('installExtensionToFolder copies strictly runtime extension files and handles errors', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'topdock-ext-install-test-'));
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const sourceDir = path.join(__dirname, '..', 'chrome-extension');
  const targetDir = path.join(tmpDir, 'userData', 'chrome-extension');

  const ok = installExtensionToFolder({ sourceDir, targetDir });
  assert.equal(ok.ok, true);
  assert.equal(ok.targetDir, targetDir);
  assert.deepEqual(ok.files, EXTENSION_FILES);
  assert.equal(Object.isFrozen(ok), true);

  const copiedFiles = fs.readdirSync(targetDir).sort();
  assert.deepEqual(copiedFiles, [...EXTENSION_FILES].sort());

  // Validation errors return structured { ok: false, error } without throwing
  assert.equal(installExtensionToFolder({ sourceDir: '', targetDir }).ok, false);
  assert.equal(installExtensionToFolder({ sourceDir, targetDir: '' }).ok, false);

  const missingSrc = installExtensionToFolder({
    sourceDir: path.join(tmpDir, 'does-not-exist'),
    targetDir: path.join(tmpDir, 'out2'),
  });
  assert.equal(missingSrc.ok, false);
  assert.ok(missingSrc.error);
});
