'use strict';

const childProcess = require('node:child_process');
const {
  CONTROL_COMMAND_TIMEOUT_MS,
  RADIO_KINDS,
} = require('../shared/constants');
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
} = require('../shared/systemControls');
const {
  buildRadiosReadScript,
  buildRadioWriteScript,
  parseRadiosReadResponse,
  parseRadioWriteResponse,
} = require('../shared/radioControls');
const {
  validateWifiSsid,
  parseNetshWifiInterfaces,
  parseNetshWifiNetworks,
  buildBluetoothDevicesScript,
  parseBluetoothDevicesResponse,
} = require('../shared/networkPanels');

/**
 * Injectable, single-flight coalescing adapter for Windows volume, brightness, Wi-Fi & Bluetooth.
 * Uses inline PowerShell -EncodedCommand (UTF-16LE base64) with zero external .ps1 files.
 */
function createSystemControlsService({
  execFileImpl = childProcess.execFile,
  timeoutMs = CONTROL_COMMAND_TIMEOUT_MS,
} = {}) {
  const cache = {
    volume: null,
    muted: null,
    brightness: null,
    brightnessSupported: null,
    volumeError: null,
    brightnessError: null,
    wifiSupported: null,
    wifiEnabled: null,
    wifiError: null,
    bluetoothSupported: null,
    bluetoothEnabled: null,
    bluetoothError: null,
  };

  let volumeInFlight = false;
  let pendingVolume = null;
  let volumeFlushPromise = null;

  let brightnessInFlight = false;
  let pendingBrightness = null;
  let brightnessFlushPromise = null;

  const radioInFlight = {
    [RADIO_KINDS.WIFI]: null,
    [RADIO_KINDS.BLUETOOTH]: null,
  };

  function runPowerShell(script, maxBuffer = 65536) {
    const encoded = encodePowerShellCommand(script);
    return new Promise((resolve) => {
      execFileImpl(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-ExecutionPolicy',
          'Bypass',
          '-EncodedCommand',
          encoded,
        ],
        {
          windowsHide: true,
          timeout: timeoutMs,
          maxBuffer,
        },
        (error, stdout) => {
          if (error) {
            resolve({ ok: false, error: error.message || String(error), stdout: String(stdout || '') });
            return;
          }
          resolve({ ok: true, stdout: String(stdout || ''), error: null });
        }
      );
    });
  }

  function runNetsh(args) {
    return new Promise((resolve) => {
      execFileImpl(
        'netsh.exe',
        args,
        {
          windowsHide: true,
          timeout: timeoutMs,
          maxBuffer: 262144,
        },
        (error, stdout) => {
          const text = String(stdout || '');
          if (error) {
            resolve({ ok: false, error: error.message || String(error), stdout: text });
            return;
          }
          resolve({ ok: true, stdout: text, error: null });
        }
      );
    });
  }

  function snapshotState() {
    return Object.freeze({
      volume: cache.volume,
      muted: cache.muted,
      brightness: cache.brightness,
      brightnessSupported: cache.brightnessSupported,
      volumeError: cache.volumeError,
      brightnessError: cache.brightnessError,
      wifiSupported: cache.wifiSupported,
      wifiEnabled: cache.wifiEnabled,
      wifiError: cache.wifiError,
      bluetoothSupported: cache.bluetoothSupported,
      bluetoothEnabled: cache.bluetoothEnabled,
      bluetoothError: cache.bluetoothError,
    });
  }

  function applyVolumeResult(rawResult) {
    if (!rawResult.ok) {
      cache.volumeError = rawResult.error;
      return Object.freeze({
        ok: false,
        volume: cache.volume,
        muted: cache.muted,
        error: rawResult.error,
      });
    }

    const parsed = parseVolumeResponse(rawResult.stdout);
    if (!parsed.ok) {
      cache.volumeError = parsed.error;
      return Object.freeze({
        ok: false,
        volume: cache.volume,
        muted: cache.muted,
        error: parsed.error,
      });
    }

    cache.volume = parsed.volume;
    cache.muted = parsed.muted;
    cache.volumeError = null;
    return Object.freeze({
      ok: true,
      volume: parsed.volume,
      muted: parsed.muted,
      error: null,
    });
  }

  function applyBrightnessResult(rawResult) {
    if (!rawResult.ok) {
      cache.brightnessError = rawResult.error;
      return Object.freeze({
        ok: false,
        supported: cache.brightnessSupported,
        brightness: cache.brightness,
        error: rawResult.error,
      });
    }

    const parsed = parseBrightnessResponse(rawResult.stdout);
    if (!parsed.ok) {
      cache.brightnessError = parsed.error;
      return Object.freeze({
        ok: false,
        supported: cache.brightnessSupported,
        brightness: cache.brightness,
        error: parsed.error,
      });
    }

    cache.brightnessSupported = parsed.supported;
    cache.brightness = parsed.brightness;
    cache.brightnessError = null;
    return Object.freeze({
      ok: true,
      supported: parsed.supported,
      brightness: parsed.brightness,
      error: null,
    });
  }

  function applyRadiosReadResult(rawResult) {
    if (!rawResult.ok) {
      cache.wifiError = rawResult.error;
      cache.bluetoothError = rawResult.error;
      return;
    }

    const parsed = parseRadiosReadResponse(rawResult.stdout);
    if (!parsed.ok) {
      cache.wifiError = parsed.error;
      cache.bluetoothError = parsed.error;
      return;
    }

    cache.wifiSupported = parsed.wifi.supported;
    cache.wifiEnabled = parsed.wifi.enabled;
    cache.wifiError = null;
    cache.bluetoothSupported = parsed.bluetooth.supported;
    cache.bluetoothEnabled = parsed.bluetooth.enabled;
    cache.bluetoothError = null;
  }

  function applyRadioWriteResult(kind, rawResult) {
    const supportedKey = kind === RADIO_KINDS.WIFI ? 'wifiSupported' : 'bluetoothSupported';
    const enabledKey = kind === RADIO_KINDS.WIFI ? 'wifiEnabled' : 'bluetoothEnabled';
    const errorKey = kind === RADIO_KINDS.WIFI ? 'wifiError' : 'bluetoothError';

    if (!rawResult.ok) {
      cache[errorKey] = rawResult.error;
      return Object.freeze({
        ok: false,
        kind,
        supported: cache[supportedKey],
        enabled: cache[enabledKey],
        accessStatus: null,
        error: rawResult.error,
      });
    }

    const parsed = parseRadioWriteResponse(rawResult.stdout, kind);
    if (parsed.supported !== null) {
      cache[supportedKey] = parsed.supported;
    }
    if (parsed.enabled !== null || parsed.supported === false) {
      cache[enabledKey] = parsed.enabled;
    }
    cache[errorKey] = parsed.ok ? null : parsed.error;

    return parsed;
  }

  async function readVolume() {
    return applyVolumeResult(await runPowerShell(buildVolumeReadScript()));
  }

  async function readBrightness() {
    return applyBrightnessResult(await runPowerShell(buildBrightnessReadScript()));
  }

  async function readRadios() {
    applyRadiosReadResult(await runPowerShell(buildRadiosReadScript()));
  }

  async function getState() {
    await Promise.all([readVolume(), readBrightness(), readRadios()]);
    return snapshotState();
  }

  function setVolume(level) {
    let safeLevel;
    try {
      safeLevel = clampPercent(level);
    } catch (err) {
      return Promise.resolve(
        Object.freeze({
          ok: false,
          volume: cache.volume,
          muted: cache.muted,
          error: err.message,
        })
      );
    }

    pendingVolume = safeLevel;
    if (volumeInFlight) {
      return volumeFlushPromise;
    }

    volumeInFlight = true;
    volumeFlushPromise = (async () => {
      let lastResult = null;
      while (pendingVolume !== null) {
        const nextLevel = pendingVolume;
        pendingVolume = null;
        lastResult = applyVolumeResult(await runPowerShell(buildVolumeWriteScript(nextLevel)));
      }
      volumeInFlight = false;
      volumeFlushPromise = null;
      return lastResult;
    })();

    return volumeFlushPromise;
  }

  async function setMuted(muted) {
    if (typeof muted !== 'boolean') {
      return Object.freeze({
        ok: false,
        volume: cache.volume,
        muted: cache.muted,
        error: 'muted must be a boolean',
      });
    }

    return applyVolumeResult(await runPowerShell(buildMuteWriteScript(muted)));
  }

  function setBrightness(level) {
    let safeLevel;
    try {
      safeLevel = clampPercent(level);
    } catch (err) {
      return Promise.resolve(
        Object.freeze({
          ok: false,
          supported: cache.brightnessSupported,
          brightness: cache.brightness,
          error: err.message,
        })
      );
    }

    pendingBrightness = safeLevel;
    if (brightnessInFlight) {
      return brightnessFlushPromise;
    }

    brightnessInFlight = true;
    brightnessFlushPromise = (async () => {
      let lastResult = null;
      while (pendingBrightness !== null) {
        const nextLevel = pendingBrightness;
        pendingBrightness = null;
        lastResult = applyBrightnessResult(
          await runPowerShell(buildBrightnessWriteScript(nextLevel))
        );
      }
      brightnessInFlight = false;
      brightnessFlushPromise = null;
      return lastResult;
    })();

    return brightnessFlushPromise;
  }

  function setRadio(kind, enabled) {
    const supportedKey = kind === RADIO_KINDS.WIFI ? 'wifiSupported' : 'bluetoothSupported';
    const enabledKey = kind === RADIO_KINDS.WIFI ? 'wifiEnabled' : 'bluetoothEnabled';

    if (typeof enabled !== 'boolean') {
      return Promise.resolve(
        Object.freeze({
          ok: false,
          kind,
          supported: cache[supportedKey],
          enabled: cache[enabledKey],
          accessStatus: null,
          error: 'enabled must be a boolean',
        })
      );
    }

    if (radioInFlight[kind] !== null) {
      return radioInFlight[kind];
    }

    const promise = (async () => {
      try {
        return applyRadioWriteResult(kind, await runPowerShell(buildRadioWriteScript(kind, enabled)));
      } finally {
        radioInFlight[kind] = null;
      }
    })();

    radioInFlight[kind] = promise;
    return promise;
  }

  function setWifi(enabled) {
    return setRadio(RADIO_KINDS.WIFI, enabled);
  }

  function setBluetooth(enabled) {
    return setRadio(RADIO_KINDS.BLUETOOTH, enabled);
  }

  async function getWifiDetails() {
    const [ifaceRes, netRes] = await Promise.all([
      runNetsh(['wlan', 'show', 'interfaces']),
      runNetsh(['wlan', 'show', 'networks', 'mode=bssid']),
    ]);

    const iface = parseNetshWifiInterfaces(ifaceRes.stdout);
    const scanText = netRes.stdout || '';
    const scan = parseNetshWifiNetworks(scanText, iface.connected ? iface.ssid : null);

    let error = null;
    if (!ifaceRes.ok && !netRes.ok) {
      error = ifaceRes.error || netRes.error;
    } else if (!netRes.ok && !scan.locationRequired) {
      error = netRes.error;
    }

    return Object.freeze({
      ok: ifaceRes.ok || netRes.ok || scan.locationRequired,
      connected: iface.connected,
      ssid: iface.ssid,
      signal: iface.signal,
      authentication: iface.authentication,
      locationRequired: scan.locationRequired,
      networks: scan.networks,
      error,
    });
  }

  async function connectWifi(ssid) {
    let safeSsid;
    try {
      safeSsid = validateWifiSsid(ssid);
    } catch (err) {
      return Object.freeze({
        ok: false,
        ssid: typeof ssid === 'string' ? ssid : null,
        needsProfile: false,
        error: err.message,
      });
    }

    const res = await runNetsh(['wlan', 'connect', `name=${safeSsid}`]);
    if (!res.ok) {
      const combined = `${res.stdout} ${res.error || ''}`;
      const needsProfile = /no profile|not found|does not exist/i.test(combined);
      const detail = needsProfile
        ? 'Password required — connect once in Windows Wi-Fi Settings'
        : res.stdout.trim() || res.error || 'Failed to connect';
      return Object.freeze({
        ok: false,
        ssid: safeSsid,
        needsProfile,
        error: detail,
      });
    }

    return Object.freeze({
      ok: true,
      ssid: safeSsid,
      needsProfile: false,
      error: null,
    });
  }

  async function disconnectWifi() {
    const res = await runNetsh(['wlan', 'disconnect']);
    if (!res.ok) {
      return Object.freeze({
        ok: false,
        error: res.stdout.trim() || res.error || 'Failed to disconnect',
      });
    }

    return Object.freeze({
      ok: true,
      error: null,
    });
  }

  async function getBluetoothDevices() {
    const raw = await runPowerShell(buildBluetoothDevicesScript(), 262144);
    if (!raw.ok) {
      return Object.freeze({
        ok: false,
        error: raw.error,
        devices: Object.freeze([]),
      });
    }
    return parseBluetoothDevicesResponse(raw.stdout);
  }

  return Object.freeze({
    getState,
    setVolume,
    setMuted,
    setBrightness,
    setWifi,
    setBluetooth,
    getWifiDetails,
    connectWifi,
    disconnectWifi,
    getBluetoothDevices,
  });
}

module.exports = Object.freeze({
  createSystemControlsService,
});
