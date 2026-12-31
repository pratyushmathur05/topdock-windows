'use strict';

const {
  MAX_WIFI_NETWORKS,
  MAX_BLUETOOTH_DEVICES,
  MS_SETTINGS_URLS,
} = require('./constants');

const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;
const LOCATION_REQUIRED_RE = /location permission|location services/i;

const BT_STUB_NAME_PATTERNS = [
  /^bluetooth$/i,
  /^microsoft bluetooth/i,
  /^bluetooth le enumerator$/i,
  /^bluetooth device$/i,
  /^generic attribute profile$/i,
  /^generic access profile$/i,
  /^device information service$/i,
  /^standard serial over bluetooth/i,
  /^avrcp transport$/i,
  /^hands-free/i,
];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function clampSignal(value) {
  return Math.min(100, Math.max(0, Number.parseInt(value, 10)));
}

function parseLastJsonLine(stdout) {
  if (typeof stdout !== 'string') {
    return null;
  }

  const lines = stdout
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return null;
  }

  try {
    const parsed = JSON.parse(lines[lines.length - 1]);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Validates a Wi-Fi SSID for safe use in netsh.exe argument arrays.
 * Preserves intentional leading/trailing spaces inside valid SSIDs.
 */
function validateWifiSsid(ssid) {
  if (typeof ssid !== 'string') {
    throw new TypeError('Wi-Fi SSID must be a string');
  }

  if (ssid.trim().length === 0) {
    throw new TypeError('Wi-Fi SSID must not be empty');
  }

  if (CONTROL_CHAR_RE.test(ssid)) {
    throw new TypeError('Wi-Fi SSID must not contain control characters');
  }

  if (Buffer.byteLength(ssid, 'utf8') > 32) {
    throw new TypeError('Wi-Fi SSID must not exceed 32 UTF-8 bytes');
  }

  return ssid;
}

/**
 * Strict allowlist mapping Quick Settings targets to Windows ms-settings: URLs.
 */
function resolveMsSettingsUrl(target) {
  if (target === 'wifi') {
    return MS_SETTINGS_URLS.WIFI;
  }
  if (target === 'bluetooth') {
    return MS_SETTINGS_URLS.BLUETOOTH;
  }
  throw new TypeError(`Unsupported settings page target: ${String(target)}`);
}

/**
 * Parses `netsh wlan show interfaces` output without throwing.
 */
function parseNetshWifiInterfaces(stdout) {
  if (typeof stdout !== 'string' || stdout.trim().length === 0) {
    return Object.freeze({
      connected: false,
      ssid: null,
      signal: null,
      authentication: null,
    });
  }

  const lines = stdout.split(/\r?\n/);
  let connected = false;
  let ssid = null;
  let signal = null;
  let authentication = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const stateMatch = line.match(/^State\s*:\s*(.+)$/i);
    if (stateMatch) {
      connected = stateMatch[1].trim().toLowerCase() === 'connected';
      continue;
    }

    const ssidMatch = line.match(/^SSID\s*:\s*(.+)$/i);
    if (ssidMatch) {
      ssid = ssidMatch[1].trim();
      continue;
    }

    const authMatch = line.match(/^Authentication\s*:\s*(.+)$/i);
    if (authMatch) {
      authentication = authMatch[1].trim();
      continue;
    }

    const signalMatch = line.match(/^Signal\s*:\s*(\d+)\s*%/i);
    if (signalMatch) {
      signal = clampSignal(signalMatch[1]);
    }
  }

  if (!connected) {
    return Object.freeze({
      connected: false,
      ssid: null,
      signal: null,
      authentication: null,
    });
  }

  return Object.freeze({
    connected: true,
    ssid,
    signal,
    authentication,
  });
}

function isSecuredAuth(authentication) {
  if (typeof authentication !== 'string' || authentication.trim().length === 0) {
    return false;
  }
  return authentication.trim().toLowerCase() !== 'open';
}

/**
 * Parses `netsh wlan show networks mode=bssid` output without throwing.
 * Deduplicates by exact SSID keeping the strongest signal seen.
 */
function parseNetshWifiNetworks(stdout, connectedSsid = null) {
  if (typeof stdout !== 'string' || stdout.trim().length === 0) {
    return Object.freeze({
      locationRequired: false,
      networks: Object.freeze([]),
    });
  }

  if (LOCATION_REQUIRED_RE.test(stdout)) {
    return Object.freeze({
      locationRequired: true,
      networks: Object.freeze([]),
    });
  }

  const lines = stdout.split(/\r?\n/);
  const bySsid = new Map();
  let current = null;

  function flushCurrent() {
    if (!current || !current.ssid) {
      current = null;
      return;
    }

    const existing = bySsid.get(current.ssid);
    if (!existing || (current.signal !== null && (existing.signal === null || current.signal > existing.signal))) {
      bySsid.set(current.ssid, {
        ssid: current.ssid,
        signal: current.signal,
        authentication: current.authentication,
        secured: isSecuredAuth(current.authentication),
        connected: connectedSsid !== null && current.ssid === connectedSsid,
      });
    }
    current = null;
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const ssidHeader = line.match(/^SSID\s+\d+\s*:\s*(.*)$/i);
    if (ssidHeader) {
      flushCurrent();
      const name = ssidHeader[1].trim();
      current = name.length > 0
        ? { ssid: name, signal: null, authentication: null }
        : null;
      continue;
    }

    if (!current) {
      continue;
    }

    const authMatch = line.match(/^Authentication\s*:\s*(.+)$/i);
    if (authMatch) {
      current.authentication = authMatch[1].trim();
      continue;
    }

    const signalMatch = line.match(/^Signal\s*:\s*(\d+)\s*%/i);
    if (signalMatch) {
      const parsedSignal = clampSignal(signalMatch[1]);
      if (current.signal === null || parsedSignal > current.signal) {
        current.signal = parsedSignal;
      }
    }
  }
  flushCurrent();

  const sorted = Array.from(bySsid.values())
    .sort((a, b) => {
      if (a.connected !== b.connected) {
        return a.connected ? -1 : 1;
      }
      const sigA = a.signal === null ? -1 : a.signal;
      const sigB = b.signal === null ? -1 : b.signal;
      if (sigB !== sigA) {
        return sigB - sigA;
      }
      return a.ssid.localeCompare(b.ssid);
    })
    .slice(0, MAX_WIFI_NETWORKS)
    .map((entry) => Object.freeze(entry));

  return Object.freeze({
    locationRequired: false,
    networks: Object.freeze(sorted),
  });
}

function isBluetoothStubName(name) {
  return BT_STUB_NAME_PATTERNS.some((pattern) => pattern.test(name));
}

/**
 * Builds an inline PowerShell 5.1 script listing paired/connected Bluetooth devices.
 * Uses PnP device properties (no Administrator/UAC elevation, ASAR-safe -EncodedCommand).
 */
function buildBluetoothDevicesScript() {
  return [
    "$ProgressPreference = 'SilentlyContinue'",
    'try {',
    "  $devs = @(Get-PnpDevice -Class Bluetooth -ErrorAction SilentlyContinue | Where-Object { $_.InstanceId -match '^BTHENUM\\\\DEV_' -or $_.InstanceId -match '^BTHLE\\\\DEV_' })",
    '  $connMap = @{}',
    '  $battMap = @{}',
    '  if ($devs.Count -gt 0) {',
    '    $ids = @($devs | ForEach-Object { [string]$_.InstanceId })',
    "    $props = @(Get-PnpDeviceProperty -InstanceId $ids -KeyName '{83DA6326-97A6-4088-9453-A1923F573B29} 15','{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2' -ErrorAction SilentlyContinue)",
    '    foreach ($p in $props) {',
    '      if ($null -eq $p -or $null -eq $p.Data) { continue }',
    "      if ($p.KeyName -eq '{83DA6326-97A6-4088-9453-A1923F573B29} 15') { $connMap[[string]$p.InstanceId] = [bool]$p.Data }",
    "      elseif ($p.KeyName -eq '{104EA319-6EE2-4701-BD47-8DDBF425BBE5} 2') { $battMap[[string]$p.InstanceId] = [int]$p.Data }",
    '    }',
    '  }',
    '  $out = @()',
    '  foreach ($d in $devs) {',
    '    $name = [string]$d.FriendlyName',
    '    if ([string]::IsNullOrWhiteSpace($name)) { continue }',
    '    $id = [string]$d.InstanceId',
    '    $connected = if ($connMap.ContainsKey($id)) { $connMap[$id] } else { $false }',
    '    $battery = if ($battMap.ContainsKey($id)) { $battMap[$id] } else { $null }',
    "    $kind = if ($id -match '^BTHLE\\\\') { 'le' } else { 'classic' }",
    '    $out += @{ id = $id; name = $name; connected = $connected; battery = $battery; kind = $kind }',
    '  }',
    '  @{ ok = $true; devices = $out } | ConvertTo-Json -Compress -Depth 4',
    '} catch {',
    '  @{ ok = $false; error = $_.Exception.Message; devices = @() } | ConvertTo-Json -Compress -Depth 3',
    '}',
  ].join('\n');
}

/**
 * Safely parses stdout from buildBluetoothDevicesScript() without throwing.
 * Filters internal stubs, deduplicates by name, and sorts connected devices first.
 */
function parseBluetoothDevicesResponse(stdout) {
  const parsed = parseLastJsonLine(stdout);
  if (!parsed) {
    return Object.freeze({ ok: false, error: 'invalid_json', devices: Object.freeze([]) });
  }

  if (parsed.ok === false) {
    const errorMsg = typeof parsed.error === 'string' && parsed.error.length > 0
      ? parsed.error
      : 'bluetooth_read_failed';
    return Object.freeze({ ok: false, error: errorMsg, devices: Object.freeze([]) });
  }

  if (!Array.isArray(parsed.devices)) {
    return Object.freeze({ ok: false, error: 'invalid_bluetooth_response', devices: Object.freeze([]) });
  }

  const byKey = new Map();
  for (const raw of parsed.devices) {
    if (!isPlainObject(raw) || typeof raw.name !== 'string') {
      continue;
    }

    const name = raw.name.trim();
    if (name.length === 0 || isBluetoothStubName(name)) {
      continue;
    }

    const connected = Boolean(raw.connected);
    const battery =
      typeof raw.battery === 'number' && Number.isFinite(raw.battery)
        ? Math.min(100, Math.max(0, Math.round(raw.battery)))
        : null;
    const id = typeof raw.id === 'string' && raw.id.trim().length > 0 ? raw.id.trim() : name;
    const kind = raw.kind === 'le' ? 'le' : 'classic';
    const key = name.toLowerCase();

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, { id, name, connected, battery, kind });
      continue;
    }

    // Merge duplicate entries for the same device name (prefer connected & non-null battery)
    byKey.set(key, {
      id: existing.id,
      name: existing.name,
      connected: existing.connected || connected,
      battery: existing.battery !== null ? existing.battery : battery,
      kind: existing.kind,
    });
  }

  const devices = Array.from(byKey.values())
    .sort((a, b) => {
      if (a.connected !== b.connected) {
        return a.connected ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    })
    .slice(0, MAX_BLUETOOTH_DEVICES)
    .map((entry) => Object.freeze(entry));

  return Object.freeze({
    ok: true,
    error: null,
    devices: Object.freeze(devices),
  });
}

module.exports = Object.freeze({
  validateWifiSsid,
  resolveMsSettingsUrl,
  parseNetshWifiInterfaces,
  parseNetshWifiNetworks,
  buildBluetoothDevicesScript,
  parseBluetoothDevicesResponse,
});
