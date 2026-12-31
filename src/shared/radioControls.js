'use strict';

const {
  RADIO_KINDS,
  SYSTEM_STATE_REFRESH_COOLDOWN_MS,
} = require('./constants');

const RADIO_KIND_TO_WINRT = Object.freeze({
  [RADIO_KINDS.WIFI]: 'WiFi',
  [RADIO_KINDS.BLUETOOTH]: 'Bluetooth',
});

// Inline WinRT helper for Windows PowerShell 5.1 — requires no Administrator/UAC
// elevation, no external modules, and no external .ps1 files (ASAR-safe).
const WINRT_RADIO_PREAMBLE = [
  "$ProgressPreference = 'SilentlyContinue'",
  'Add-Type -AssemblyName System.Runtime.WindowsRuntime',
  "$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
  'function Await-WinRt([object]$WinRtTask, [Type]$ResultType) {',
  '  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)',
  '  $netTask = $asTask.Invoke($null, @($WinRtTask))',
  '  $netTask.Wait(-1) | Out-Null',
  '  return $netTask.Result',
  '}',
  '[Windows.Devices.Radios.Radio, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null',
  '[Windows.Devices.Radios.RadioAccessStatus, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null',
  '[Windows.Devices.Radios.RadioKind, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null',
  '[Windows.Devices.Radios.RadioState, Windows.System.Devices, ContentType = WindowsRuntime] | Out-Null',
].join('\n');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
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

function normalizeRadioEntry(entry) {
  if (!isPlainObject(entry) || typeof entry.supported !== 'boolean') {
    return null;
  }

  if (!entry.supported) {
    return Object.freeze({ supported: false, enabled: null });
  }

  if (typeof entry.enabled !== 'boolean') {
    return null;
  }

  return Object.freeze({ supported: true, enabled: entry.enabled });
}

/**
 * Validates and returns a supported radio kind ('wifi' or 'bluetooth').
 */
function normalizeRadioKind(kind) {
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(RADIO_KIND_TO_WINRT, kind)) {
    throw new TypeError(`Unsupported radio kind: ${String(kind)}`);
  }

  return kind;
}

/**
 * Builds an inline PowerShell 5.1 WinRT script reading Wi-Fi and Bluetooth radio states.
 */
function buildRadiosReadScript() {
  return [
    WINRT_RADIO_PREAMBLE,
    'try {',
    '  $radios = Await-WinRt ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])',
    '  $wifiRadios = @($radios | Where-Object { $_.Kind -eq [Windows.Devices.Radios.RadioKind]::WiFi })',
    '  $btRadios = @($radios | Where-Object { $_.Kind -eq [Windows.Devices.Radios.RadioKind]::Bluetooth })',
    '  $wifi = if ($wifiRadios.Count -gt 0) { @{ supported = $true; enabled = [bool]($wifiRadios | Where-Object { $_.State -eq [Windows.Devices.Radios.RadioState]::On }) } } else { @{ supported = $false; enabled = $null } }',
    '  $bt = if ($btRadios.Count -gt 0) { @{ supported = $true; enabled = [bool]($btRadios | Where-Object { $_.State -eq [Windows.Devices.Radios.RadioState]::On }) } } else { @{ supported = $false; enabled = $null } }',
    '  @{ wifi = $wifi; bluetooth = $bt } | ConvertTo-Json -Compress -Depth 3',
    '} catch {',
    '  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress',
    '}',
  ].join('\n');
}

/**
 * Builds an inline PowerShell 5.1 WinRT script toggling Wi-Fi or Bluetooth without admin/UAC.
 */
function buildRadioWriteScript(kind, enabled) {
  const safeKind = normalizeRadioKind(kind);
  if (typeof enabled !== 'boolean') {
    throw new TypeError(`enabled must be a boolean, received: ${String(enabled)}`);
  }

  const winRtKind = RADIO_KIND_TO_WINRT[safeKind];
  const targetState = enabled ? 'On' : 'Off';

  return [
    WINRT_RADIO_PREAMBLE,
    'try {',
    '  $access = Await-WinRt ([Windows.Devices.Radios.Radio]::RequestAccessAsync()) ([Windows.Devices.Radios.RadioAccessStatus])',
    '  if ($access -ne [Windows.Devices.Radios.RadioAccessStatus]::Allowed) {',
    `    @{ ok = $false; kind = '${safeKind}'; supported = $true; enabled = $null; accessStatus = [string]$access; error = ('Radio access denied: ' + [string]$access) } | ConvertTo-Json -Compress`,
    '    exit 0',
    '  }',
    '  $radios = Await-WinRt ([Windows.Devices.Radios.Radio]::GetRadiosAsync()) ([System.Collections.Generic.IReadOnlyList[Windows.Devices.Radios.Radio]])',
    `  $targets = @($radios | Where-Object { $_.Kind -eq [Windows.Devices.Radios.RadioKind]::${winRtKind} })`,
    '  if ($targets.Count -eq 0) {',
    `    @{ ok = $false; kind = '${safeKind}'; supported = $false; enabled = $null; accessStatus = [string]$access; error = 'No matching radio found' } | ConvertTo-Json -Compress`,
    '    exit 0',
    '  }',
    '  $lastStatus = [Windows.Devices.Radios.RadioAccessStatus]::Allowed',
    '  foreach ($r in $targets) {',
    `    $lastStatus = Await-WinRt ($r.SetStateAsync([Windows.Devices.Radios.RadioState]::${targetState})) ([Windows.Devices.Radios.RadioAccessStatus])`,
    '  }',
    '  $anyOn = [bool]($targets | Where-Object { $_.State -eq [Windows.Devices.Radios.RadioState]::On })',
    '  $ok = ($lastStatus -eq [Windows.Devices.Radios.RadioAccessStatus]::Allowed)',
    `  $err = if ($ok) { $null } else { 'Radio state change denied: ' + [string]$lastStatus }`,
    `  @{ ok = $ok; kind = '${safeKind}'; supported = $true; enabled = $anyOn; accessStatus = [string]$lastStatus; error = $err } | ConvertTo-Json -Compress`,
    '} catch {',
    `  @{ ok = $false; kind = '${safeKind}'; supported = $true; enabled = $null; accessStatus = $null; error = $_.Exception.Message } | ConvertTo-Json -Compress`,
    '}',
  ].join('\n');
}

/**
 * Safely parses stdout from buildRadiosReadScript() without throwing.
 */
function parseRadiosReadResponse(stdout) {
  const parsed = parseLastJsonLine(stdout);
  if (!parsed) {
    return Object.freeze({ ok: false, error: 'invalid_json' });
  }

  if (parsed.ok === false && typeof parsed.error === 'string') {
    return Object.freeze({ ok: false, error: parsed.error });
  }

  const wifi = normalizeRadioEntry(parsed.wifi);
  const bluetooth = normalizeRadioEntry(parsed.bluetooth);
  if (!wifi || !bluetooth) {
    return Object.freeze({ ok: false, error: 'invalid_radios_response' });
  }

  return Object.freeze({
    ok: true,
    wifi,
    bluetooth,
  });
}

/**
 * Safely parses stdout from buildRadioWriteScript() without throwing.
 */
function parseRadioWriteResponse(stdout, expectedKind) {
  const safeKind = normalizeRadioKind(expectedKind);
  const parsed = parseLastJsonLine(stdout);
  if (!parsed) {
    return Object.freeze({
      ok: false,
      kind: safeKind,
      supported: null,
      enabled: null,
      accessStatus: null,
      error: 'invalid_json',
    });
  }

  if (
    typeof parsed.ok !== 'boolean' ||
    typeof parsed.supported !== 'boolean' ||
    (parsed.enabled !== null && typeof parsed.enabled !== 'boolean')
  ) {
    return Object.freeze({
      ok: false,
      kind: safeKind,
      supported: null,
      enabled: null,
      accessStatus: null,
      error: 'invalid_radio_write_response',
    });
  }

  const accessStatus = typeof parsed.accessStatus === 'string' ? parsed.accessStatus : null;
  const error = typeof parsed.error === 'string' ? parsed.error : null;

  return Object.freeze({
    ok: parsed.ok,
    kind: safeKind,
    supported: parsed.supported,
    enabled: parsed.supported ? parsed.enabled : null,
    accessStatus,
    error,
  });
}

/**
 * Cooldown guard deciding whether to refresh hardware state on dock reveal.
 */
function shouldRefreshSystemState(
  lastRefreshMs,
  nowMs,
  cooldownMs = SYSTEM_STATE_REFRESH_COOLDOWN_MS
) {
  if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
    throw new TypeError(`nowMs must be a finite number, received: ${String(nowMs)}`);
  }

  if (typeof cooldownMs !== 'number' || !Number.isFinite(cooldownMs) || cooldownMs < 0) {
    throw new RangeError(
      `cooldownMs must be a non-negative finite number, received: ${String(cooldownMs)}`
    );
  }

  if (typeof lastRefreshMs !== 'number' || !Number.isFinite(lastRefreshMs)) {
    return true;
  }

  return nowMs - lastRefreshMs >= cooldownMs;
}

module.exports = Object.freeze({
  normalizeRadioKind,
  buildRadiosReadScript,
  buildRadioWriteScript,
  parseRadiosReadResponse,
  parseRadioWriteResponse,
  shouldRefreshSystemState,
});
