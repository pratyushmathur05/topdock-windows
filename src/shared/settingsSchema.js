'use strict';

const {
  SETTINGS_MIN_GLASS_OPACITY,
  SETTINGS_MAX_GLASS_OPACITY,
  SETTINGS_MIN_HOVER_DELAY_MS,
  SETTINGS_MAX_HOVER_DELAY_MS,
  SETTINGS_MIN_AUTOHIDE_DELAY_MS,
  SETTINGS_MAX_AUTOHIDE_DELAY_MS,
  DEFAULT_SETTINGS,
} = require('./constants');

const KNOWN_SETTING_KEYS = Object.freeze([
  'glassOpacity',
  'hoverTriggerDelayMs',
  'autoHideDelayMs',
  'launchAtStartup',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampOpacity(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_SETTINGS.glassOpacity;
  }
  const clamped = Math.min(SETTINGS_MAX_GLASS_OPACITY, Math.max(SETTINGS_MIN_GLASS_OPACITY, value));
  return Math.round(clamped * 100) / 100;
}

function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

/**
 * Safely normalizes arbitrary input onto DEFAULT_SETTINGS without throwing.
 * Strips unknown properties and returns a frozen settings object.
 */
function normalizeSettings(rawSettings) {
  const source = isPlainObject(rawSettings) ? rawSettings : {};

  return Object.freeze({
    glassOpacity: clampOpacity(source.glassOpacity),
    hoverTriggerDelayMs: clampInt(
      source.hoverTriggerDelayMs,
      SETTINGS_MIN_HOVER_DELAY_MS,
      SETTINGS_MAX_HOVER_DELAY_MS,
      DEFAULT_SETTINGS.hoverTriggerDelayMs
    ),
    autoHideDelayMs: clampInt(
      source.autoHideDelayMs,
      SETTINGS_MIN_AUTOHIDE_DELAY_MS,
      SETTINGS_MAX_AUTOHIDE_DELAY_MS,
      DEFAULT_SETTINGS.autoHideDelayMs
    ),
    launchAtStartup:
      typeof source.launchAtStartup === 'boolean'
        ? source.launchAtStartup
        : DEFAULT_SETTINGS.launchAtStartup,
  });
}

/**
 * Applies known keys from a partial patch onto normalized current settings.
 */
function mergeSettings(current, patch) {
  const base = normalizeSettings(current);
  if (!isPlainObject(patch)) {
    return base;
  }

  const next = { ...base };
  for (const key of KNOWN_SETTING_KEYS) {
    if (Object.prototype.hasOwnProperty.call(patch, key)) {
      next[key] = patch[key];
    }
  }

  return normalizeSettings(next);
}

/**
 * Safely parses settings JSON without throwing, falling back to DEFAULT_SETTINGS on error.
 */
function parseSettingsJson(rawJson) {
  if (typeof rawJson !== 'string') {
    return Object.freeze({ ok: false, error: 'invalid_input', settings: DEFAULT_SETTINGS });
  }

  let parsed;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return Object.freeze({ ok: false, error: 'invalid_json', settings: DEFAULT_SETTINGS });
  }

  if (!isPlainObject(parsed)) {
    return Object.freeze({ ok: false, error: 'invalid_shape', settings: DEFAULT_SETTINGS });
  }

  return Object.freeze({
    ok: true,
    error: null,
    settings: normalizeSettings(parsed),
  });
}

/**
 * Serializes normalized settings as pretty-printed JSON with a trailing newline.
 */
function serializeSettings(settings) {
  return `${JSON.stringify(normalizeSettings(settings), null, 2)}\n`;
}

module.exports = Object.freeze({
  normalizeSettings,
  mergeSettings,
  parseSettingsJson,
  serializeSettings,
});
