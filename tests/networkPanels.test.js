'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  validateWifiSsid,
  resolveMsSettingsUrl,
  parseNetshWifiInterfaces,
  parseNetshWifiNetworks,
  buildBluetoothDevicesScript,
  parseBluetoothDevicesResponse,
} = require('../src/shared/networkPanels');

test('validateWifiSsid accepts valid SSIDs (preserving spaces) and rejects invalid values', () => {
  assert.equal(validateWifiSsid('HomeNet'), 'HomeNet');
  assert.equal(validateWifiSsid(' Cafe WiFi '), ' Cafe WiFi ');
  assert.equal(validateWifiSsid('a'.repeat(32)), 'a'.repeat(32));

  for (const bad of [null, undefined, 123, '', '   ', 'bad\nssid', 'bad\x00ssid', 'a'.repeat(33), 'é'.repeat(17)]) {
    assert.throws(() => validateWifiSsid(bad), TypeError, `Expected reject for ${String(bad)}`);
  }
});

test('resolveMsSettingsUrl enforces strict allowlist', () => {
  assert.equal(resolveMsSettingsUrl('wifi'), 'ms-settings:network-wifi');
  assert.equal(resolveMsSettingsUrl('bluetooth'), 'ms-settings:bluetooth');

  for (const bad of ['display', 'ms-settings:wifi', 'https://evil.com', null, undefined, '']) {
    assert.throws(() => resolveMsSettingsUrl(bad), TypeError);
  }
});

test('parseNetshWifiInterfaces parses connected, disconnected, and empty outputs without matching BSSID', () => {
  assert.deepEqual(parseNetshWifiInterfaces(''), {
    connected: false,
    ssid: null,
    signal: null,
    authentication: null,
  });
  assert.deepEqual(parseNetshWifiInterfaces(null), {
    connected: false,
    ssid: null,
    signal: null,
    authentication: null,
  });

  const disconnected = parseNetshWifiInterfaces(
    '    State                  : disconnected\r\n    SSID                   : OldNet\r\n'
  );
  assert.deepEqual(disconnected, {
    connected: false,
    ssid: null,
    signal: null,
    authentication: null,
  });

  const connected = parseNetshWifiInterfaces([
    'There is 1 interface on the system:',
    '    State                  : connected',
    '    SSID                   : Studio-5G',
    '    BSSID                  : 11:22:33:44:55:66',
    '    Authentication         : WPA2-Personal',
    '    Signal                 : 84%',
  ].join('\r\n'));

  assert.deepEqual(connected, {
    connected: true,
    ssid: 'Studio-5G',
    signal: 84,
    authentication: 'WPA2-Personal',
  });
  assert.equal(Object.isFrozen(connected), true);

  const blankFields = parseNetshWifiInterfaces([
    '    State                  : connected',
    '    SSID                   :   ',
    '    Authentication         :   ',
    '    Signal                 : 150%',
  ].join('\n'));
  assert.deepEqual(blankFields, {
    connected: true,
    ssid: null,
    signal: 100,
    authentication: null,
  });
});

test('parseNetshWifiNetworks detects location block, deduplicates strongest signal, sorts, and caps', () => {
  assert.deepEqual(parseNetshWifiNetworks(''), {
    locationRequired: false,
    networks: [],
  });
  assert.deepEqual(parseNetshWifiNetworks(null), {
    locationRequired: false,
    networks: [],
  });

  const locBlocked = parseNetshWifiNetworks(
    'Network shell commands need location permission to access WLAN information.'
  );
  assert.deepEqual(locBlocked, {
    locationRequired: true,
    networks: [],
  });

  const sample = [
    'SSID 1 : ',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 90%',
    'SSID 2 : CafeFree',
    '    Authentication          : Open',
    '    Signal             : 45%',
    'SSID 3 : HomeNet',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 60%',
    'SSID 4 : HomeNet',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 88%',
    '    Signal             : 72%',
    'SSID 5 : Office-5G',
    '    Authentication          : WPA3-Personal',
    '    Signal             : 95%',
    'SSID 6 : AlphaOpen',
    '    Authentication          : ',
    'SSID 7 : <img src=x onerror="window.__xss=1">',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 50%',
    'SSID 8 : BetaNet',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 40%',
    'SSID 9 : BetaNet',
    '    Authentication          : WPA2-Personal',
    '    Signal             : 20%',
    'SSID 10 : GammaNet',
    '    Authentication          : Open',
    'SSID 11 : GammaNet',
    '    Authentication          : Open',
    '    Signal             : 35%',
  ].join('\r\n');

  const parsed = parseNetshWifiNetworks(sample, 'HomeNet');
  assert.equal(parsed.locationRequired, false);
  assert.equal(Object.isFrozen(parsed), true);
  assert.equal(Object.isFrozen(parsed.networks), true);
  assert.equal(parsed.networks.length, 7);

  // Connected network comes first with strongest signal preserved
  assert.deepEqual(parsed.networks[0], {
    ssid: 'HomeNet',
    signal: 88,
    authentication: 'WPA2-Personal',
    secured: true,
    connected: true,
  });
  assert.equal(parsed.networks[1].ssid, 'Office-5G');
  assert.equal(parsed.networks[2].ssid, '<img src=x onerror="window.__xss=1">');
  assert.equal(parsed.networks[3].ssid, 'CafeFree');
  assert.equal(parsed.networks[3].secured, false);
  assert.equal(parsed.networks[4].ssid, 'BetaNet');
  assert.equal(parsed.networks[4].signal, 40);
  assert.equal(parsed.networks[5].ssid, 'GammaNet');
  assert.equal(parsed.networks[5].signal, 35);
  assert.equal(parsed.networks[6].ssid, 'AlphaOpen');
  assert.equal(parsed.networks[6].secured, false);
  assert.equal(parsed.networks[6].signal, null);
});

test('parseNetshWifiNetworks handles tie-breaking by SSID and caps at 25 networks', () => {
  const blocks = [];
  for (let i = 30; i >= 1; i -= 1) {
    blocks.push(`SSID ${i} : Net-${String(i).padStart(2, '0')}\r\n    Authentication : WPA2-Personal\r\n    Signal : 70%`);
  }
  const parsed = parseNetshWifiNetworks(blocks.join('\r\n'));
  assert.equal(parsed.networks.length, 25);
  assert.equal(parsed.networks[0].ssid, 'Net-01');
  assert.equal(parsed.networks[24].ssid, 'Net-25');
});

test('buildBluetoothDevicesScript is inline PowerShell 5.1 safe', () => {
  const script = buildBluetoothDevicesScript();
  assert.ok(script.startsWith("$ProgressPreference = 'SilentlyContinue'"));
  assert.match(script, /Get-PnpDevice -Class Bluetooth/);
  assert.match(script, /ConvertTo-Json -Compress/);
  assert.equal(script.includes('\\"'), false);
});

test('parseBluetoothDevicesResponse filters stubs, merges duplicates, sorts connected first, and handles errors', () => {
  assert.deepEqual(parseBluetoothDevicesResponse(null), {
    ok: false,
    error: 'invalid_json',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('   '), {
    ok: false,
    error: 'invalid_json',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('[]'), {
    ok: false,
    error: 'invalid_json',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('not-json'), {
    ok: false,
    error: 'invalid_json',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('{"ok":false,"error":"winrt_boom"}'), {
    ok: false,
    error: 'winrt_boom',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('{"ok":false}'), {
    ok: false,
    error: 'bluetooth_read_failed',
    devices: [],
  });
  assert.deepEqual(parseBluetoothDevicesResponse('{"ok":true,"devices":"nope"}'), {
    ok: false,
    error: 'invalid_bluetooth_response',
    devices: [],
  });

  const payload = {
    ok: true,
    devices: [
      null,
      { name: '   ' },
      { name: 'Microsoft Bluetooth Enumerator', connected: true },
      { name: 'Bluetooth LE Enumerator', connected: false },
      { id: 'BTHENUM\\DEV_2', name: 'Keychron K2', connected: false, battery: 120, kind: 'classic' },
      { id: 'BTHLE\\DEV_1', name: 'AirPods Pro', connected: false, battery: null, kind: 'le' },
      { id: 'BTHENUM\\DEV_1', name: 'AirPods Pro', connected: true, battery: 82.4, kind: 'classic' },
      { id: 'BTHLE\\DEV_3', name: 'AirPods Pro', connected: false, battery: 50, kind: 'le' },
      { id: '', name: 'MX Master 3', connected: false, battery: null, kind: 'le' },
    ],
  };

  const parsed = parseBluetoothDevicesResponse(`\uFEFFnoise\r\n${JSON.stringify(payload)}\r\n`);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.error, null);
  assert.equal(Object.isFrozen(parsed), true);
  assert.equal(Object.isFrozen(parsed.devices), true);
  assert.deepEqual(parsed.devices, [
    { id: 'BTHLE\\DEV_1', name: 'AirPods Pro', connected: true, battery: 82, kind: 'le' },
    { id: 'BTHENUM\\DEV_2', name: 'Keychron K2', connected: false, battery: 100, kind: 'classic' },
    { id: 'MX Master 3', name: 'MX Master 3', connected: false, battery: null, kind: 'le' },
  ]);
});
