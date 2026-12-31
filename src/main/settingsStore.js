'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT_SETTINGS } = require('../shared/constants');
const {
  normalizeSettings,
  parseSettingsJson,
  serializeSettings,
} = require('../shared/settingsSchema');

/**
 * Atomic, corruption-proof local JSON settings store with injectable fs implementation.
 */
function createSettingsStore({ filePath, fsImpl = fs } = {}) {
  if (typeof filePath !== 'string' || filePath.trim().length === 0) {
    throw new TypeError('settings filePath must be a non-empty string');
  }

  function load() {
    let raw;
    try {
      raw = fsImpl.readFileSync(filePath, 'utf8');
    } catch (err) {
      const code = err && err.code;
      return Object.freeze({
        settings: DEFAULT_SETTINGS,
        loadedFromDisk: false,
        warning: code === 'ENOENT' ? null : err.message || String(err),
      });
    }

    const parsed = parseSettingsJson(raw);
    if (!parsed.ok) {
      return Object.freeze({
        settings: DEFAULT_SETTINGS,
        loadedFromDisk: false,
        warning: `Invalid settings file (${parsed.error}); using defaults`,
      });
    }

    return Object.freeze({
      settings: parsed.settings,
      loadedFromDisk: true,
      warning: null,
    });
  }

  function save(nextSettings) {
    const normalized = normalizeSettings(nextSettings);
    const tmpPath = `${filePath}.tmp`;

    try {
      fsImpl.mkdirSync(path.dirname(filePath), { recursive: true });
      fsImpl.writeFileSync(tmpPath, serializeSettings(normalized), 'utf8');
      fsImpl.renameSync(tmpPath, filePath);
      return Object.freeze({ ok: true, settings: normalized, error: null });
    } catch (err) {
      try {
        if (fsImpl.existsSync(tmpPath)) {
          fsImpl.unlinkSync(tmpPath);
        }
      } catch {
        // Ignore cleanup failure when reporting primary write error.
      }
      return Object.freeze({
        ok: false,
        settings: normalized,
        error: err && err.message ? err.message : String(err),
      });
    }
  }

  return Object.freeze({
    filePath,
    load,
    save,
  });
}

/**
 * Safely applies Windows startup registration only when packaged.
 * Dev runs (`npm start`) never modify startup registry keys.
 */
function applyStartupSetting({ appImpl, isPackaged, openAtLogin }) {
  if (!isPackaged) {
    return Object.freeze({ applied: false, reason: 'dev_mode' });
  }

  if (!appImpl || typeof appImpl.setLoginItemSettings !== 'function') {
    return Object.freeze({ applied: false, reason: 'unsupported' });
  }

  try {
    appImpl.setLoginItemSettings({ openAtLogin: Boolean(openAtLogin) });
    return Object.freeze({ applied: true, reason: null });
  } catch (err) {
    return Object.freeze({
      applied: false,
      reason: err && err.message ? err.message : String(err),
    });
  }
}

module.exports = Object.freeze({
  createSettingsStore,
  applyStartupSetting,
});
