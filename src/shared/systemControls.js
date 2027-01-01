'use strict';

const {
  DOCK_DEFAULT_HEIGHT,
  DOCK_POPOVER_EXTRA_HEIGHT,
  DOCK_SETTINGS_EXTRA_HEIGHT,
  DOCK_LIST_PANEL_EXTRA_HEIGHT,
  CONTROL_MIN_LEVEL,
  CONTROL_MAX_LEVEL,
  CONTROL_PANELS,
} = require('./constants');

const ALLOWED_PANELS = new Set(Object.values(CONTROL_PANELS));

// Windows Core Audio COM interop (no external modules or .ps1 files needed — ASAR safe).
const CORE_AUDIO_CS_PREAMBLE = [
  "$ProgressPreference = 'SilentlyContinue'",
  "if (-not ('TopDockAudio' -as [type])) {",
  "Add-Type -TypeDefinition @'",
  'using System;',
  'using System.Runtime.InteropServices;',
  '[Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IAudioEndpointVolume {',
  '  int NotImpl1();',
  '  int NotImpl2();',
  '  int GetChannelCount(out int pnChannelCount);',
  '  int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);',
  '  int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);',
  '  int GetMasterVolumeLevel(out float pfLevelDB);',
  '  int GetMasterVolumeLevelScalar(out float pfLevel);',
  '  int SetChannelVolumeLevel(uint nChannel, float fLevelDB, ref Guid pguidEventContext);',
  '  int SetChannelVolumeLevelScalar(uint nChannel, float fLevel, ref Guid pguidEventContext);',
  '  int GetChannelVolumeLevel(uint nChannel, out float pfLevelDB);',
  '  int GetChannelVolumeLevelScalar(uint nChannel, out float pfLevel);',
  '  int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);',
  '  int GetMute([MarshalAs(UnmanagedType.Bool)] out bool pbMute);',
  '}',
  '[Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IMMDevice {',
  '  int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);',
  '}',
  '[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]',
  'interface IMMDeviceEnumerator {',
  '  int NotImpl1();',
  '  int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice);',
  '}',
  '[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]',
  'class MMDeviceEnumerator {}',
  'public static class TopDockAudio {',
  '  static IAudioEndpointVolume GetEndpoint() {',
  '    var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());',
  '    IMMDevice device;',
  '    Marshal.ThrowExceptionForHR(enumerator.GetDefaultAudioEndpoint(0, 1, out device));',
  '    object epObj;',
  '    Guid iid = typeof(IAudioEndpointVolume).GUID;',
  '    Marshal.ThrowExceptionForHR(device.Activate(ref iid, 23, IntPtr.Zero, out epObj));',
  '    Marshal.ReleaseComObject(device);',
  '    Marshal.ReleaseComObject(enumerator);',
  '    return (IAudioEndpointVolume)epObj;',
  '  }',
  '  public static string Read() {',
  '    var ep = GetEndpoint();',
  '    float level;',
  '    bool muted;',
  '    Marshal.ThrowExceptionForHR(ep.GetMasterVolumeLevelScalar(out level));',
  '    Marshal.ThrowExceptionForHR(ep.GetMute(out muted));',
  '    Marshal.ReleaseComObject(ep);',
  '    int pct = (int)Math.Round(level * 100.0);',
  '    return "{\\"volume\\":" + pct + ",\\"muted\\":" + (muted ? "true" : "false") + "}";',
  '  }',
  '  public static string SetVolume(int pct) {',
  '    var ep = GetEndpoint();',
  '    Guid ctx = Guid.Empty;',
  '    Marshal.ThrowExceptionForHR(ep.SetMasterVolumeLevelScalar(pct / 100.0f, ref ctx));',
  '    Marshal.ReleaseComObject(ep);',
  '    return Read();',
  '  }',
  '  public static string SetMute(bool muted) {',
  '    var ep = GetEndpoint();',
  '    Guid ctx = Guid.Empty;',
  '    Marshal.ThrowExceptionForHR(ep.SetMute(muted, ref ctx));',
  '    Marshal.ReleaseComObject(ep);',
  '    return Read();',
  '  }',
  '}',
  "'@",
  '}',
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

/**
 * Clamps and rounds a finite numeric percentage into CONTROL_MIN_LEVEL..CONTROL_MAX_LEVEL.
 */
function clampPercent(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`Percentage value must be a finite number, received: ${String(value)}`);
  }

  return Math.min(CONTROL_MAX_LEVEL, Math.max(CONTROL_MIN_LEVEL, Math.round(value)));
}

/**
 * Encodes a PowerShell script as UTF-16LE Base64 for `-EncodedCommand`.
 */
function encodePowerShellCommand(script) {
  if (typeof script !== 'string' || script.trim().length === 0) {
    throw new TypeError('PowerShell script must be a non-empty string');
  }

  return Buffer.from(script, 'utf16le').toString('base64');
}

function buildVolumeReadScript() {
  return `${CORE_AUDIO_CS_PREAMBLE}\n[TopDockAudio]::Read()`;
}

function buildVolumeWriteScript(level) {
  const safeLevel = clampPercent(level);
  return `${CORE_AUDIO_CS_PREAMBLE}\n[TopDockAudio]::SetVolume(${safeLevel})`;
}

function buildMuteWriteScript(muted) {
  if (typeof muted !== 'boolean') {
    throw new TypeError(`muted must be a boolean, received: ${String(muted)}`);
  }

  const psBool = muted ? '$true' : '$false';
  return `${CORE_AUDIO_CS_PREAMBLE}\n[TopDockAudio]::SetMute(${psBool})`;
}

function buildBrightnessReadScript() {
  return [
    "$ProgressPreference = 'SilentlyContinue'",
    'try {',
    '  $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction Stop | Select-Object -First 1',
    '  if ($null -eq $m) { Write-Output \'{"supported":false,"brightness":null}\' }',
    '  else { Write-Output (\'{"supported":true,"brightness":\' + [int]$m.CurrentBrightness + \'}\') }',
    '} catch {',
    '  Write-Output \'{"supported":false,"brightness":null}\'',
    '}',
  ].join('\n');
}

function buildBrightnessWriteScript(level) {
  const safeLevel = clampPercent(level);
  return [
    "$ProgressPreference = 'SilentlyContinue'",
    'try {',
    '  $m = Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop | Select-Object -First 1',
    '  if ($null -eq $m) { Write-Output \'{"supported":false,"brightness":null}\' }',
    `  else { Invoke-CimMethod -InputObject $m -MethodName WmiSetBrightness -Arguments @{ Timeout = [uint32]1; Brightness = [byte]${safeLevel} } -ErrorAction Stop | Out-Null; Write-Output '{"supported":true,"brightness":${safeLevel}}' }`,
    '} catch {',
    '  Write-Output \'{"supported":false,"brightness":null}\'',
    '}',
  ].join('\n');
}

/**
 * Safely parses stdout from Core Audio volume read/write scripts without throwing.
 */
function parseVolumeResponse(stdout) {
  const parsed = parseLastJsonLine(stdout);
  if (!parsed) {
    return Object.freeze({ ok: false, error: 'invalid_json' });
  }

  if (
    typeof parsed.volume !== 'number' ||
    !Number.isFinite(parsed.volume) ||
    typeof parsed.muted !== 'boolean'
  ) {
    return Object.freeze({ ok: false, error: 'invalid_volume_response' });
  }

  return Object.freeze({
    ok: true,
    volume: clampPercent(parsed.volume),
    muted: parsed.muted,
  });
}

/**
 * Safely parses stdout from WMI brightness read/write scripts without throwing.
 */
function parseBrightnessResponse(stdout) {
  const parsed = parseLastJsonLine(stdout);
  if (!parsed) {
    return Object.freeze({ ok: false, error: 'invalid_json' });
  }

  if (typeof parsed.supported !== 'boolean') {
    return Object.freeze({ ok: false, error: 'invalid_brightness_response' });
  }

  if (!parsed.supported) {
    return Object.freeze({ ok: true, supported: false, brightness: null });
  }

  if (typeof parsed.brightness !== 'number' || !Number.isFinite(parsed.brightness)) {
    return Object.freeze({ ok: false, error: 'invalid_brightness_response' });
  }

  return Object.freeze({
    ok: true,
    supported: true,
    brightness: clampPercent(parsed.brightness),
  });
}

/**
 * Normalizes a requested control popover panel name.
 */
function normalizePanelName(panel) {
  return typeof panel === 'string' && ALLOWED_PANELS.has(panel) ? panel : null;
}

/**
 * Returns the dock window height needed for the collapsed pill or an open popover panel.
 */
function getPopoverDockHeight(
  panel,
  baseHeight = DOCK_DEFAULT_HEIGHT,
  extraHeight = DOCK_POPOVER_EXTRA_HEIGHT,
  settingsExtraHeight = DOCK_SETTINGS_EXTRA_HEIGHT,
  listExtraHeight = DOCK_LIST_PANEL_EXTRA_HEIGHT
) {
  const normalized = normalizePanelName(panel);
  if (normalized === CONTROL_PANELS.SETTINGS) {
    return baseHeight + settingsExtraHeight;
  }
  if (
    normalized === CONTROL_PANELS.WIFI ||
    normalized === CONTROL_PANELS.BLUETOOTH ||
    normalized === CONTROL_PANELS.CLIPBOARD
  ) {
    return baseHeight + listExtraHeight;
  }
  return normalized !== null ? baseHeight + extraHeight : baseHeight;
}

module.exports = Object.freeze({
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
});
