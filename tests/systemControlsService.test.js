'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createSystemControlsService } = require('../src/main/systemControlsService');

function decodeEncodedCommand(args) {
  const idx = args.indexOf('-EncodedCommand');
  assert.ok(idx >= 0 && args[idx + 1], 'Expected -EncodedCommand argument');
  return Buffer.from(args[idx + 1], 'base64').toString('utf16le');
}

test('systemControlsService reads volume, brightness, and radios in parallel with safe flags', async () => {
  const calls = [];
  const execFileImpl = (file, args, options, callback) => {
    const script = decodeEncodedCommand(args);
    calls.push({ file, args, options, script });

    if (script.includes('TopDockAudio')) {
      callback(null, '{"volume":62,"muted":false}\n');
      return;
    }
    if (script.includes('Windows.Devices.Radios.Radio')) {
      callback(
        null,
        '{"wifi":{"supported":true,"enabled":true},"bluetooth":{"supported":false,"enabled":null}}\n'
      );
      return;
    }
    callback(null, '{"supported":false,"brightness":null}\n');
  };

  const service = createSystemControlsService({ execFileImpl, timeoutMs: 2500 });
  const state = await service.getState();

  assert.deepEqual(state, {
    volume: 62,
    muted: false,
    brightness: null,
    brightnessSupported: false,
    volumeError: null,
    brightnessError: null,
    wifiSupported: true,
    wifiEnabled: true,
    wifiError: null,
    bluetoothSupported: false,
    bluetoothEnabled: null,
    bluetoothError: null,
  });

  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.file, 'powershell.exe');
    assert.ok(call.args.includes('-NoProfile'));
    assert.ok(call.args.includes('-NonInteractive'));
    assert.ok(call.args.includes('-EncodedCommand'));
    assert.equal(call.options.windowsHide, true);
    assert.equal(call.options.timeout, 2500);
  }
});

test('systemControlsService coalesces rapid concurrent volume and brightness writes to final value', async () => {
  const volumeWrites = [];
  const brightnessWrites = [];
  const pendingCallbacks = [];

  const execFileImpl = (_file, args, _options, callback) => {
    const script = decodeEncodedCommand(args);
    const volMatch = script.match(/SetVolume\((\d+)\)/);
    if (volMatch) {
      const value = Number(volMatch[1]);
      volumeWrites.push(value);
      pendingCallbacks.push(() => callback(null, JSON.stringify({ volume: value, muted: false })));
      return;
    }

    const briMatch = script.match(/\[byte\](\d+)/);
    if (briMatch) {
      const value = Number(briMatch[1]);
      brightnessWrites.push(value);
      pendingCallbacks.push(() => callback(null, JSON.stringify({ supported: true, brightness: value })));
    }
  };

  const service = createSystemControlsService({ execFileImpl });

  const vPromises = [
    service.setVolume(10),
    service.setVolume(25),
    service.setVolume(40),
    service.setVolume(65),
    service.setVolume(80),
  ];

  const bPromises = [
    service.setBrightness(20),
    service.setBrightness(35),
    service.setBrightness(50),
    service.setBrightness(70),
    service.setBrightness(90),
  ];

  while (pendingCallbacks.length > 0) {
    const next = pendingCallbacks.shift();
    next();
    await new Promise((r) => setImmediate(r));
  }

  const vResults = await Promise.all(vPromises);
  const bResults = await Promise.all(bPromises);

  assert.deepEqual(volumeWrites, [10, 80]);
  assert.deepEqual(brightnessWrites, [20, 90]);
  assert.equal(vResults[vResults.length - 1].volume, 80);
  assert.equal(bResults[bResults.length - 1].brightness, 90);
});

test('systemControlsService handles setWifi/setBluetooth single-flight, denied, missing, and errors', async () => {
  let radioCalls = 0;
  let pendingCb = null;

  const execFileImpl = (_file, args, _options, callback) => {
    const script = decodeEncodedCommand(args);
    if (script.includes('SetStateAsync') && script.includes('RadioKind]::WiFi')) {
      radioCalls += 1;
      pendingCb = callback;
      return;
    }
    if (script.includes('SetStateAsync') && script.includes('RadioKind]::Bluetooth')) {
      callback(
        null,
        '{"ok":false,"kind":"bluetooth","supported":true,"enabled":null,"accessStatus":"DeniedByUser","error":"Radio access denied: DeniedByUser"}'
      );
      return;
    }
    callback(new Error('exec_fail'), '');
  };

  const service = createSystemControlsService({ execFileImpl });

  // Double-click Wi-Fi -> only 1 PowerShell call runs (single-flight guard)
  const w1 = service.setWifi(false);
  const w2 = service.setWifi(true);
  assert.equal(w1, w2);
  assert.equal(radioCalls, 1);

  pendingCb(
    null,
    '{"ok":true,"kind":"wifi","supported":true,"enabled":false,"accessStatus":"Allowed","error":null}'
  );
  const wifiResult = await w1;
  assert.deepEqual(wifiResult, {
    ok: true,
    kind: 'wifi',
    supported: true,
    enabled: false,
    accessStatus: 'Allowed',
    error: null,
  });

  // Bluetooth DeniedByUser surfaces cleanly
  const btResult = await service.setBluetooth(false);
  assert.equal(btResult.ok, false);
  assert.equal(btResult.accessStatus, 'DeniedByUser');

  // Invalid boolean returns structured error
  const badRadio = await service.setWifi('off');
  assert.equal(badRadio.ok, false);

  // Read error populates both radio errors cleanly
  const errState = await service.getState();
  assert.equal(errState.wifiError, 'exec_fail');
  assert.equal(errState.bluetoothError, 'exec_fail');
});

test('systemControlsService handles missing radio, write errors, setMuted, and invalid inputs', async () => {
  let mode = 'corrupt';
  const execFileImpl = (_file, args, _options, callback) => {
    const script = decodeEncodedCommand(args);
    if (mode === 'fail') {
      callback(new Error('timeout'), '');
      return;
    }
    if (script.includes('SetMute($true)')) {
      callback(null, '{"volume":40,"muted":true}');
      return;
    }
    if (script.includes('SetStateAsync') && script.includes('RadioKind]::Bluetooth')) {
      callback(
        null,
        '{"ok":false,"kind":"bluetooth","supported":false,"enabled":null,"accessStatus":"Allowed","error":"No matching radio found"}'
      );
      return;
    }
    callback(null, 'corrupt output');
  };

  const service = createSystemControlsService({ execFileImpl });

  const muted = await service.setMuted(true);
  assert.deepEqual(muted, { ok: true, volume: 40, muted: true, error: null });

  const missingBt = await service.setBluetooth(true);
  assert.equal(missingBt.ok, false);
  assert.equal(missingBt.supported, false);

  const badMute = await service.setMuted('yes');
  assert.equal(badMute.ok, false);
  const badVol = await service.setVolume(NaN);
  assert.equal(badVol.ok, false);
  const badBri = await service.setBrightness('max');
  assert.equal(badBri.ok, false);

  const corruptState = await service.getState();
  assert.equal(corruptState.volumeError, 'invalid_json');
  assert.equal(corruptState.brightnessError, 'invalid_json');
  assert.equal(corruptState.wifiError, 'invalid_json');
  assert.equal(corruptState.bluetoothError, 'invalid_json');

  mode = 'fail';
  const failedVol = await service.setVolume(55);
  assert.equal(failedVol.ok, false);
  assert.equal(failedVol.error, 'timeout');
  const failedBri = await service.setBrightness(55);
  assert.equal(failedBri.ok, false);
  assert.equal(failedBri.error, 'timeout');
  const failedWifi = await service.setWifi(true);
  assert.equal(failedWifi.ok, false);
  assert.equal(failedWifi.error, 'timeout');
});

test('systemControlsService getWifiDetails, connectWifi, disconnectWifi use netsh arg arrays safely', async () => {
  const netshCalls = [];
  const execFileImpl = (file, args, options, callback) => {
    assert.equal(file, 'netsh.exe');
    assert.equal(options.windowsHide, true);
    netshCalls.push(args);

    const joined = args.join(' ');
    if (joined === 'wlan show interfaces') {
      callback(
        null,
        '    State                  : connected\r\n    SSID                   : HomeNet\r\n    BSSID                  : aa:bb:cc:dd:ee:ff\r\n    Signal                 : 88%\r\n    Authentication         : WPA2-Personal\r\n'
      );
      return;
    }
    if (joined === 'wlan show networks mode=bssid') {
      callback(
        null,
        'SSID 1 : HomeNet\r\n    Authentication : WPA2-Personal\r\n    Signal : 88%\r\nSSID 2 : CafeWifi\r\n    Authentication : Open\r\n    Signal : 54%\r\n'
      );
      return;
    }
    if (args[0] === 'wlan' && args[1] === 'connect') {
      if (args[2] === 'name=UnknownNet') {
        callback(new Error('exit 1'), 'There is no profile "UnknownNet" assigned to the specified interface.');
        return;
      }
      callback(null, 'Connection request was completed successfully.');
      return;
    }
    if (joined === 'wlan disconnect') {
      callback(null, 'Disconnection request was completed successfully.');
      return;
    }
    callback(new Error('unexpected'), '');
  };

  const service = createSystemControlsService({ execFileImpl });
  const details = await service.getWifiDetails();
  assert.equal(details.ok, true);
  assert.equal(details.connected, true);
  assert.equal(details.ssid, 'HomeNet');
  assert.equal(details.signal, 88);
  assert.equal(details.locationRequired, false);
  assert.equal(details.networks.length, 2);
  assert.equal(details.networks[0].connected, true);

  const okConn = await service.connectWifi('CafeWifi');
  assert.deepEqual(okConn, { ok: true, ssid: 'CafeWifi', needsProfile: false, error: null });

  const missingProfile = await service.connectWifi('UnknownNet');
  assert.equal(missingProfile.ok, false);
  assert.equal(missingProfile.needsProfile, true);

  const invalidSsid = await service.connectWifi('bad\nssid');
  assert.equal(invalidSsid.ok, false);
  assert.equal(invalidSsid.needsProfile, false);

  const disc = await service.disconnectWifi();
  assert.deepEqual(disc, { ok: true, error: null });

  assert.equal(netshCalls.length, 5);
});

test('systemControlsService getWifiDetails handles location block and errors; getBluetoothDevices handles ok and error', async () => {
  let mode = 'location';
  const execFileImpl = (file, args, _options, callback) => {
    if (file === 'netsh.exe') {
      if (mode === 'location') {
        if (args[2] === 'interfaces') {
          callback(null, 'State : disconnected');
          return;
        }
        callback(new Error('exit 1'), 'Location services must be enabled.');
        return;
      }
      callback(new Error('netsh_fail'), '');
      return;
    }
    if (file === 'powershell.exe') {
      if (mode === 'bt_fail') {
        callback(new Error('ps_fail'), '');
        return;
      }
      callback(
        null,
        JSON.stringify({
          ok: true,
          devices: [
            { id: 'BTHENUM\\DEV_1', name: 'Sony WH-1000XM5', connected: true, battery: 90, kind: 'classic' },
          ],
        })
      );
    }
  };

  const service = createSystemControlsService({ execFileImpl });
  const loc = await service.getWifiDetails();
  assert.equal(loc.locationRequired, true);
  assert.equal(loc.ok, true);

  mode = 'fail';
  const wifiErr = await service.getWifiDetails();
  assert.equal(wifiErr.ok, false);
  assert.equal(wifiErr.error, 'netsh_fail');
  const discErr = await service.disconnectWifi();
  assert.equal(discErr.ok, false);

  const btOk = await service.getBluetoothDevices();
  assert.equal(btOk.ok, true);
  assert.equal(btOk.devices.length, 1);

  mode = 'bt_fail';
  const btErr = await service.getBluetoothDevices();
  assert.equal(btErr.ok, false);
  assert.equal(btErr.error, 'ps_fail');
});
