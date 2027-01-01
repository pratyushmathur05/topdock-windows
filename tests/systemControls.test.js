'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  clampPercent,
  encodePowerShellCommand,
  buildVolumeReadScript,
  buildVolumeWriteScript,
  buildMuteWriteScript,
  buildBrightnessReadScript,
  buildBrightnessWriteScript,
  parseVolumeResponse,
  parseBrightnessResponse,
  normalizePanelName,
  getPopoverDockHeight,
} = require('../src/shared/systemControls');

test('clampPercent rounds and clamps into 0..100 and rejects non-finite inputs', () => {
  assert.equal(clampPercent(0), 0);
  assert.equal(clampPercent(42.6), 43);
  assert.equal(clampPercent(100), 100);
  assert.equal(clampPercent(-15), 0);
  assert.equal(clampPercent(150), 100);

  for (const bad of [NaN, Infinity, -Infinity, '50', null, undefined]) {
    assert.throws(() => clampPercent(bad), TypeError);
  }
});

test('encodePowerShellCommand round-trips UTF-16LE base64 and validates input', () => {
  const script = 'Write-Output "TopDock — OK"';
  const encoded = encodePowerShellCommand(script);
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), script);

  for (const bad of ['', '   ', null, undefined, 123]) {
    assert.throws(() => encodePowerShellCommand(bad), TypeError);
  }
});

test('script builders interpolate only safe integers/booleans', () => {
  assert.match(buildVolumeReadScript(), /\[TopDockAudio\]::Read\(\)/);
  assert.match(buildVolumeWriteScript(64.4), /\[TopDockAudio\]::SetVolume\(64\)/);
  assert.match(buildVolumeWriteScript(250), /\[TopDockAudio\]::SetVolume\(100\)/);
  assert.match(buildVolumeWriteScript(-5), /\[TopDockAudio\]::SetVolume\(0\)/);

  assert.match(buildMuteWriteScript(true), /\[TopDockAudio\]::SetMute\(\$true\)/);
  assert.match(buildMuteWriteScript(false), /\[TopDockAudio\]::SetMute\(\$false\)/);
  assert.throws(() => buildMuteWriteScript('true'), TypeError);
  assert.throws(() => buildMuteWriteScript(1), TypeError);

  assert.match(buildBrightnessReadScript(), /WmiMonitorBrightness/);
  assert.match(buildBrightnessWriteScript(72.6), /\[byte\]73/);
  assert.match(buildBrightnessWriteScript(999), /\[byte\]100/);
  assert.match(buildBrightnessWriteScript(-1), /\[byte\]0/);
});

test('parseVolumeResponse safely handles BOM, noise, clamping, and bad output', () => {
  const ok = parseVolumeResponse('\uFEFFinfo line\r\n{"volume":120,"muted":false}\r\n');
  assert.deepEqual(ok, { ok: true, volume: 100, muted: false });
  assert.equal(Object.isFrozen(ok), true);

  assert.deepEqual(parseVolumeResponse('{"volume":35,"muted":true}'), {
    ok: true,
    volume: 35,
    muted: true,
  });

  assert.deepEqual(parseVolumeResponse(null), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseVolumeResponse('   \n  '), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseVolumeResponse('not json'), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseVolumeResponse('[]'), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseVolumeResponse('{"volume":"50","muted":false}'), {
    ok: false,
    error: 'invalid_volume_response',
  });
  assert.deepEqual(parseVolumeResponse('{"volume":50,"muted":"no"}'), {
    ok: false,
    error: 'invalid_volume_response',
  });
});

test('parseBrightnessResponse handles supported, unsupported, and malformed output', () => {
  const supported = parseBrightnessResponse('{"supported":true,"brightness":82}');
  assert.deepEqual(supported, { ok: true, supported: true, brightness: 82 });
  assert.equal(Object.isFrozen(supported), true);

  const unsupported = parseBrightnessResponse('\uFEFF{"supported":false,"brightness":null}\n');
  assert.deepEqual(unsupported, { ok: true, supported: false, brightness: null });

  assert.deepEqual(parseBrightnessResponse(''), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseBrightnessResponse('bad'), { ok: false, error: 'invalid_json' });
  assert.deepEqual(parseBrightnessResponse('{"brightness":50}'), {
    ok: false,
    error: 'invalid_brightness_response',
  });
  assert.deepEqual(parseBrightnessResponse('{"supported":true,"brightness":"high"}'), {
    ok: false,
    error: 'invalid_brightness_response',
  });
});

test('normalizePanelName and getPopoverDockHeight handle valid and invalid panels', () => {
  assert.equal(normalizePanelName('volume'), 'volume');
  assert.equal(normalizePanelName('brightness'), 'brightness');
  assert.equal(normalizePanelName('wifi'), 'wifi');
  assert.equal(normalizePanelName('bluetooth'), 'bluetooth');
  assert.equal(normalizePanelName('clipboard'), 'clipboard');
  assert.equal(normalizePanelName('settings'), 'settings');
  for (const invalid of [null, undefined, 'audio', '', 123]) {
    assert.equal(normalizePanelName(invalid), null);
  }

  assert.equal(getPopoverDockHeight(null), 80);
  assert.equal(getPopoverDockHeight('volume'), 168);
  assert.equal(getPopoverDockHeight('brightness'), 168);
  assert.equal(getPopoverDockHeight('wifi'), 320);
  assert.equal(getPopoverDockHeight('bluetooth'), 320);
  assert.equal(getPopoverDockHeight('clipboard'), 320);
  assert.equal(getPopoverDockHeight('settings'), 296);
  assert.equal(getPopoverDockHeight('audio', 90, 50, 120, 200), 90);
  assert.equal(getPopoverDockHeight('volume', 90, 50, 120, 200), 140);
  assert.equal(getPopoverDockHeight('settings', 90, 50, 120, 200), 210);
  assert.equal(getPopoverDockHeight('wifi', 90, 50, 120, 200), 290);
  assert.equal(getPopoverDockHeight('bluetooth', 90, 50, 120, 200), 290);
  assert.equal(getPopoverDockHeight('clipboard', 90, 50, 120, 200), 290);
});
