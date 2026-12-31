'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { encodePowerShellCommand } = require('../src/shared/systemControls');
const {
  normalizeRadioKind,
  buildRadiosReadScript,
  buildRadioWriteScript,
  parseRadiosReadResponse,
  parseRadioWriteResponse,
  shouldRefreshSystemState,
} = require('../src/shared/radioControls');

test('normalizeRadioKind accepts only wifi and bluetooth', () => {
  assert.equal(normalizeRadioKind('wifi'), 'wifi');
  assert.equal(normalizeRadioKind('bluetooth'), 'bluetooth');

  for (const bad of ['cellular', 'WIFI', '', null, undefined, 123, 'toString']) {
    assert.throws(() => normalizeRadioKind(bad), TypeError);
  }
});

test('buildRadiosReadScript builds ASAR-safe WinRT script encoding cleanly', () => {
  const script = buildRadiosReadScript();
  assert.match(script, /\$ProgressPreference = 'SilentlyContinue'/);
  assert.match(script, /Windows\.Devices\.Radios\.Radio/);
  assert.match(script, /GetRadiosAsync\(\)/);
  assert.match(script, /ConvertTo-Json -Compress/);

  const encoded = encodePowerShellCommand(script);
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), script);
});

test('buildRadioWriteScript maps strictly allowlisted kinds and states', () => {
  const wifiOn = buildRadioWriteScript('wifi', true);
  assert.match(wifiOn, /RequestAccessAsync\(\)/);
  assert.match(wifiOn, /RadioKind\]::WiFi/);
  assert.match(wifiOn, /RadioState\]::On/);
  assert.match(wifiOn, /kind = 'wifi'/);

  const btOff = buildRadioWriteScript('bluetooth', false);
  assert.match(btOff, /RadioKind\]::Bluetooth/);
  assert.match(btOff, /RadioState\]::Off/);
  assert.match(btOff, /kind = 'bluetooth'/);

  assert.throws(() => buildRadioWriteScript('nfc', true), TypeError);
  assert.throws(() => buildRadioWriteScript('wifi', 'on'), TypeError);
  assert.throws(() => buildRadioWriteScript('bluetooth', 1), TypeError);
});

test('parseRadiosReadResponse handles valid, unsupported, BOM, error, and invalid output', () => {
  const both = parseRadiosReadResponse(
    '\uFEFFnoise\n{"wifi":{"supported":true,"enabled":true},"bluetooth":{"supported":true,"enabled":false}}\n'
  );
  assert.deepEqual(both, {
    ok: true,
    wifi: { supported: true, enabled: true },
    bluetooth: { supported: true, enabled: false },
  });
  assert.equal(Object.isFrozen(both), true);
  assert.equal(Object.isFrozen(both.wifi), true);

  const mixed = parseRadiosReadResponse(
    '{"wifi":{"supported":true,"enabled":false},"bluetooth":{"supported":false,"enabled":true}}'
  );
  assert.deepEqual(mixed, {
    ok: true,
    wifi: { supported: true, enabled: false },
    bluetooth: { supported: false, enabled: null },
  });

  assert.deepEqual(parseRadiosReadResponse('{"ok":false,"error":"WinRT failed"}'), {
    ok: false,
    error: 'WinRT failed',
  });

  assert.deepEqual(parseRadiosReadResponse(null), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseRadiosReadResponse(''), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseRadiosReadResponse('not json'), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseRadiosReadResponse('[]'), { ok: false, error: 'invalid_json' });

  assert.deepEqual(parseRadiosReadResponse('{"wifi":null,"bluetooth":{"supported":false,"enabled":null}}'), {
    ok: false,
    error: 'invalid_radios_response',
  });
  assert.deepEqual(
    parseRadiosReadResponse('{"wifi":{"supported":true,"enabled":"yes"},"bluetooth":{"supported":false,"enabled":null}}'),
    { ok: false, error: 'invalid_radios_response' }
  );
});

test('parseRadioWriteResponse handles success, denied, missing radio, and bad output', () => {
  const ok = parseRadioWriteResponse(
    '{"ok":true,"kind":"wifi","supported":true,"enabled":true,"accessStatus":"Allowed","error":null}',
    'wifi'
  );
  assert.deepEqual(ok, {
    ok: true,
    kind: 'wifi',
    supported: true,
    enabled: true,
    accessStatus: 'Allowed',
    error: null,
  });
  assert.equal(Object.isFrozen(ok), true);

  const denied = parseRadioWriteResponse(
    '{"ok":false,"kind":"bluetooth","supported":true,"enabled":null,"accessStatus":"DeniedByUser","error":"Radio access denied: DeniedByUser"}',
    'bluetooth'
  );
  assert.deepEqual(denied, {
    ok: false,
    kind: 'bluetooth',
    supported: true,
    enabled: null,
    accessStatus: 'DeniedByUser',
    error: 'Radio access denied: DeniedByUser',
  });

  const missing = parseRadioWriteResponse(
    '{"ok":false,"kind":"bluetooth","supported":false,"enabled":true,"error":"No matching radio found"}',
    'bluetooth'
  );
  assert.deepEqual(missing, {
    ok: false,
    kind: 'bluetooth',
    supported: false,
    enabled: null,
    accessStatus: null,
    error: 'No matching radio found',
  });

  assert.deepEqual(parseRadioWriteResponse('bad', 'wifi'), {
    ok: false,
    kind: 'wifi',
    supported: null,
    enabled: null,
    accessStatus: null,
    error: 'invalid_json',
  });
  assert.deepEqual(parseRadioWriteResponse('{"ok":"yes","supported":true,"enabled":true}', 'wifi'), {
    ok: false,
    kind: 'wifi',
    supported: null,
    enabled: null,
    accessStatus: null,
    error: 'invalid_radio_write_response',
  });

  assert.throws(() => parseRadioWriteResponse('{}', 'ethernet'), TypeError);
});

test('shouldRefreshSystemState enforces cooldown and validates arguments', () => {
  assert.equal(shouldRefreshSystemState(null, 1000), true);
  assert.equal(shouldRefreshSystemState(NaN, 1000), true);
  assert.equal(shouldRefreshSystemState(1000, 5999), false);
  assert.equal(shouldRefreshSystemState(1000, 6000), true);
  assert.equal(shouldRefreshSystemState(1000, 9000), true);
  assert.equal(shouldRefreshSystemState(1000, 1200, 100), true);
  assert.equal(shouldRefreshSystemState(1000, 1050, 100), false);

  assert.throws(() => shouldRefreshSystemState(0, NaN), TypeError);
  assert.throws(() => shouldRefreshSystemState(0, '1000'), TypeError);
  assert.throws(() => shouldRefreshSystemState(0, 1000, -1), RangeError);
  assert.throws(() => shouldRefreshSystemState(0, 1000, Infinity), RangeError);
});
