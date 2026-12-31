'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { DEFAULT_SETTINGS } = require('../src/shared/constants');
const { createSettingsStore, applyStartupSetting } = require('../src/main/settingsStore');

test('createSettingsStore validates filePath', () => {
  assert.throws(() => createSettingsStore({}), TypeError);
  assert.throws(() => createSettingsStore({ filePath: '   ' }), TypeError);
});

test('settingsStore handles missing file, atomic save/load, corrupted JSON, and failed rename cleanup', (t) => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'topdock-settings-test-'));
  t.after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const filePath = path.join(tmpDir, 'nested', 'settings.json');
  const store = createSettingsStore({ filePath });

  // Missing file -> defaults, no warning
  const initial = store.load();
  assert.deepEqual(initial, {
    settings: DEFAULT_SETTINGS,
    loadedFromDisk: false,
    warning: null,
  });

  // Save creates nested dir, writes atomically (no leftover .tmp), reloads cleanly
  const saved = store.save({
    glassOpacity: 0.55,
    hoverTriggerDelayMs: 250,
    autoHideDelayMs: 800,
    launchAtStartup: true,
  });
  assert.equal(saved.ok, true);
  assert.equal(fs.existsSync(filePath), true);
  assert.equal(fs.existsSync(`${filePath}.tmp`), false);

  const reloaded = store.load();
  assert.deepEqual(reloaded, {
    settings: {
      glassOpacity: 0.55,
      hoverTriggerDelayMs: 250,
      autoHideDelayMs: 800,
      launchAtStartup: true,
    },
    loadedFromDisk: true,
    warning: null,
  });

  // Corrupted file falls back cleanly without throwing
  fs.writeFileSync(filePath, '{corrupt', 'utf8');
  const corrupt = store.load();
  assert.equal(corrupt.loadedFromDisk, false);
  assert.deepEqual(corrupt.settings, DEFAULT_SETTINGS);
  assert.ok(corrupt.warning);

  // Failed rename cleans up .tmp file
  const failingFs = {
    readFileSync: fs.readFileSync,
    mkdirSync: fs.mkdirSync,
    writeFileSync: fs.writeFileSync,
    existsSync: fs.existsSync,
    unlinkSync: fs.unlinkSync,
    renameSync: () => {
      throw new Error('rename_denied');
    },
  };
  const failingStore = createSettingsStore({ filePath, fsImpl: failingFs });
  const failedSave = failingStore.save(DEFAULT_SETTINGS);
  assert.equal(failedSave.ok, false);
  assert.equal(failedSave.error, 'rename_denied');
  assert.equal(fs.existsSync(`${filePath}.tmp`), false);
});

test('applyStartupSetting guards dev mode and catches errors cleanly', () => {
  let calls = 0;
  const mockApp = {
    setLoginItemSettings: (opts) => {
      calls += 1;
      assert.deepEqual(opts, { openAtLogin: true });
    },
  };

  const dev = applyStartupSetting({ appImpl: mockApp, isPackaged: false, openAtLogin: true });
  assert.deepEqual(dev, { applied: false, reason: 'dev_mode' });
  assert.equal(calls, 0);

  const prod = applyStartupSetting({ appImpl: mockApp, isPackaged: true, openAtLogin: true });
  assert.deepEqual(prod, { applied: true, reason: null });
  assert.equal(calls, 1);

  const unsupported = applyStartupSetting({ appImpl: {}, isPackaged: true, openAtLogin: false });
  assert.deepEqual(unsupported, { applied: false, reason: 'unsupported' });

  const throwingApp = {
    setLoginItemSettings: () => {
      throw new Error('registry_blocked');
    },
  };
  const failed = applyStartupSetting({ appImpl: throwingApp, isPackaged: true, openAtLogin: true });
  assert.deepEqual(failed, { applied: false, reason: 'registry_blocked' });
});
