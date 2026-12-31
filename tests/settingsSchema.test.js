'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { DEFAULT_SETTINGS } = require('../src/shared/constants');
const {
  normalizeSettings,
  mergeSettings,
  parseSettingsJson,
  serializeSettings,
} = require('../src/shared/settingsSchema');

test('normalizeSettings validates, clamps, rounds, strips unknown keys, and freezes output', () => {
  const normalized = normalizeSettings({
    glassOpacity: 0.626,
    hoverTriggerDelayMs: 249.7,
    autoHideDelayMs: 800.2,
    launchAtStartup: true,
    extra: 'ignored',
  });

  assert.deepEqual(normalized, {
    glassOpacity: 0.63,
    hoverTriggerDelayMs: 250,
    autoHideDelayMs: 800,
    launchAtStartup: true,
  });
  assert.equal(Object.isFrozen(normalized), true);
  assert.equal('extra' in normalized, false);

  // Clamping out-of-range values
  assert.deepEqual(
    normalizeSettings({
      glassOpacity: 0.1,
      hoverTriggerDelayMs: -50,
      autoHideDelayMs: 10,
      launchAtStartup: false,
    }),
    {
      glassOpacity: 0.35,
      hoverTriggerDelayMs: 0,
      autoHideDelayMs: 100,
      launchAtStartup: false,
    }
  );
  assert.deepEqual(
    normalizeSettings({
      glassOpacity: 1.5,
      hoverTriggerDelayMs: 5000,
      autoHideDelayMs: 9999,
      launchAtStartup: 'yes',
    }),
    {
      glassOpacity: 0.95,
      hoverTriggerDelayMs: 1000,
      autoHideDelayMs: 2000,
      launchAtStartup: false,
    }
  );

  // Invalid inputs fall back to defaults
  assert.deepEqual(normalizeSettings(null), DEFAULT_SETTINGS);
  assert.deepEqual(normalizeSettings([]), DEFAULT_SETTINGS);
  assert.deepEqual(
    normalizeSettings({ glassOpacity: NaN, hoverTriggerDelayMs: 'fast', autoHideDelayMs: Infinity }),
    DEFAULT_SETTINGS
  );
});

test('mergeSettings applies only known patch keys and ignores non-plain patches', () => {
  const base = { glassOpacity: 0.6, hoverTriggerDelayMs: 200, autoHideDelayMs: 500, launchAtStartup: true };
  assert.deepEqual(mergeSettings(base, null), base);
  assert.deepEqual(mergeSettings(base, []), base);
  assert.deepEqual(mergeSettings(base, 'bad'), base);

  const merged = mergeSettings(base, { glassOpacity: 0.9, unknown: 123 });
  assert.deepEqual(merged, {
    glassOpacity: 0.9,
    hoverTriggerDelayMs: 200,
    autoHideDelayMs: 500,
    launchAtStartup: true,
  });
  assert.equal(Object.isFrozen(merged), true);
});

test('parseSettingsJson and serializeSettings round-trip safely without throwing', () => {
  const sample = {
    glassOpacity: 0.55,
    hoverTriggerDelayMs: 250,
    autoHideDelayMs: 700,
    launchAtStartup: true,
  };
  const serialized = serializeSettings(sample);
  assert.ok(serialized.endsWith('\n'));

  const parsed = parseSettingsJson(serialized);
  assert.deepEqual(parsed, { ok: true, error: null, settings: sample });
  assert.equal(Object.isFrozen(parsed), true);

  assert.deepEqual(parseSettingsJson(null), {
    ok: false,
    error: 'invalid_input',
    settings: DEFAULT_SETTINGS,
  });
  assert.deepEqual(parseSettingsJson('{bad json'), {
    ok: false,
    error: 'invalid_json',
    settings: DEFAULT_SETTINGS,
  });
  assert.deepEqual(parseSettingsJson('[]'), {
    ok: false,
    error: 'invalid_shape',
    settings: DEFAULT_SETTINGS,
  });
  assert.deepEqual(parseSettingsJson('null'), {
    ok: false,
    error: 'invalid_shape',
    settings: DEFAULT_SETTINGS,
  });
});
