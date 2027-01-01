'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// Sandboxed preloads (sandbox: true) cannot require relative modules like
// '../shared/constants' at runtime in Electron 45 (throws "module not found").
// Keep these values in sync with src/shared/constants.js.
const APP_NAME = 'TopDock';
const PROTOCOL_VERSION = 1;
const DOCK_VISIBILITY_CHANNEL = 'dock:visibility';
const DOCK_SET_PANEL_CHANNEL = 'dock:set-panel';
const TABS_GET_CURRENT_CHANNEL = 'tabs:get-current';
const TABS_UPDATE_CHANNEL = 'tabs:update';
const TAB_SWITCH_CHANNEL = 'tab:switch';
const MEDIA_GET_CURRENT_CHANNEL = 'media:get-current';
const MEDIA_UPDATE_CHANNEL = 'media:update';
const MEDIA_COMMAND_CHANNEL = 'media:command';
const SYSTEM_GET_STATE_CHANNEL = 'system:get-state';
const SYSTEM_SET_VOLUME_CHANNEL = 'system:set-volume';
const SYSTEM_SET_MUTED_CHANNEL = 'system:set-muted';
const SYSTEM_SET_BRIGHTNESS_CHANNEL = 'system:set-brightness';
const SYSTEM_SET_WIFI_CHANNEL = 'system:set-wifi';
const SYSTEM_SET_BLUETOOTH_CHANNEL = 'system:set-bluetooth';
const SYSTEM_GET_WIFI_DETAILS_CHANNEL = 'system:get-wifi-details';
const SYSTEM_CONNECT_WIFI_CHANNEL = 'system:connect-wifi';
const SYSTEM_DISCONNECT_WIFI_CHANNEL = 'system:disconnect-wifi';
const SYSTEM_GET_BLUETOOTH_DEVICES_CHANNEL = 'system:get-bluetooth-devices';
const SYSTEM_OPEN_SETTINGS_PAGE_CHANNEL = 'system:open-settings-page';
const SETTINGS_GET_CHANNEL = 'settings:get';
const SETTINGS_UPDATE_CHANNEL = 'settings:update';
const SETTINGS_RESET_CHANNEL = 'settings:reset';
const CLIPBOARD_GET_HISTORY_CHANNEL = 'clipboard:get-history';
const CLIPBOARD_COPY_ITEM_CHANNEL = 'clipboard:copy-item';
const CLIPBOARD_REMOVE_ITEM_CHANNEL = 'clipboard:remove-item';
const CLIPBOARD_CLEAR_CHANNEL = 'clipboard:clear';
const CLIPBOARD_UPDATE_CHANNEL = 'clipboard:update';
const ALLOWED_MEDIA_COMMANDS = new Set(['play_pause', 'next', 'previous']);
const ALLOWED_PANELS = new Set(['volume', 'brightness', 'wifi', 'bluetooth', 'clipboard', 'settings']);
const ALLOWED_SETTINGS_PAGES = new Set(['wifi', 'bluetooth']);
const ALLOWED_SETTING_KEYS = [
  'glassOpacity',
  'hoverTriggerDelayMs',
  'autoHideDelayMs',
  'launchAtStartup',
];

function clampPercent(value) {
  return Math.min(100, Math.max(0, Math.round(value)));
}

function onVisibilityChange(callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('onVisibilityChange callback must be a function');
  }

  const listener = (_event, payload) => {
    callback({ visible: Boolean(payload && payload.visible) });
  };

  ipcRenderer.on(DOCK_VISIBILITY_CHANNEL, listener);
  return () => {
    ipcRenderer.removeListener(DOCK_VISIBILITY_CHANNEL, listener);
  };
}

function setPanel(panel) {
  const normalized = typeof panel === 'string' && ALLOWED_PANELS.has(panel) ? panel : null;
  return ipcRenderer.invoke(DOCK_SET_PANEL_CHANNEL, normalized);
}

function getTabs() {
  return ipcRenderer.invoke(TABS_GET_CURRENT_CHANNEL);
}

function onTabsUpdate(callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('onTabsUpdate callback must be a function');
  }

  const listener = (_event, snapshot) => {
    callback(snapshot);
  };

  ipcRenderer.on(TABS_UPDATE_CHANNEL, listener);
  return () => {
    ipcRenderer.removeListener(TABS_UPDATE_CHANNEL, listener);
  };
}

function switchTab(target) {
  const tabId = target && target.tabId;
  const windowId = target && target.windowId;
  if (
    typeof tabId !== 'number' ||
    !Number.isSafeInteger(tabId) ||
    tabId <= 0 ||
    typeof windowId !== 'number' ||
    !Number.isSafeInteger(windowId) ||
    windowId <= 0
  ) {
    return false;
  }

  ipcRenderer.send(TAB_SWITCH_CHANNEL, { tabId, windowId });
  return true;
}

function getMedia() {
  return ipcRenderer.invoke(MEDIA_GET_CURRENT_CHANNEL);
}

function onMediaUpdate(callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('onMediaUpdate callback must be a function');
  }

  const listener = (_event, state) => {
    callback(state);
  };

  ipcRenderer.on(MEDIA_UPDATE_CHANNEL, listener);
  return () => {
    ipcRenderer.removeListener(MEDIA_UPDATE_CHANNEL, listener);
  };
}

function sendMediaCommand(command) {
  if (!ALLOWED_MEDIA_COMMANDS.has(command)) {
    return false;
  }

  ipcRenderer.send(MEDIA_COMMAND_CHANNEL, command);
  return true;
}

function getSystemState() {
  return ipcRenderer.invoke(SYSTEM_GET_STATE_CHANNEL);
}

function setVolume(level) {
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return Promise.resolve({ ok: false, error: 'invalid_level' });
  }
  return ipcRenderer.invoke(SYSTEM_SET_VOLUME_CHANNEL, clampPercent(level));
}

function setMuted(muted) {
  return ipcRenderer.invoke(SYSTEM_SET_MUTED_CHANNEL, Boolean(muted));
}

function setBrightness(level) {
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return Promise.resolve({ ok: false, error: 'invalid_level' });
  }
  return ipcRenderer.invoke(SYSTEM_SET_BRIGHTNESS_CHANNEL, clampPercent(level));
}

function setWifi(enabled) {
  return ipcRenderer.invoke(SYSTEM_SET_WIFI_CHANNEL, Boolean(enabled));
}

function setBluetooth(enabled) {
  return ipcRenderer.invoke(SYSTEM_SET_BLUETOOTH_CHANNEL, Boolean(enabled));
}

function getWifiDetails() {
  return ipcRenderer.invoke(SYSTEM_GET_WIFI_DETAILS_CHANNEL);
}

function connectWifi(ssid) {
  if (typeof ssid !== 'string') {
    return Promise.resolve({ ok: false, error: 'invalid_ssid' });
  }
  return ipcRenderer.invoke(SYSTEM_CONNECT_WIFI_CHANNEL, ssid);
}

function disconnectWifi() {
  return ipcRenderer.invoke(SYSTEM_DISCONNECT_WIFI_CHANNEL);
}

function getBluetoothDevices() {
  return ipcRenderer.invoke(SYSTEM_GET_BLUETOOTH_DEVICES_CHANNEL);
}

function openSettingsPage(target) {
  if (typeof target !== 'string' || !ALLOWED_SETTINGS_PAGES.has(target)) {
    return Promise.resolve({ ok: false, error: 'unsupported_target' });
  }
  return ipcRenderer.invoke(SYSTEM_OPEN_SETTINGS_PAGE_CHANNEL, target);
}

function getSettings() {
  return ipcRenderer.invoke(SETTINGS_GET_CHANNEL);
}

function updateSettings(patch) {
  const sanitized = {};
  if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
    for (const key of ALLOWED_SETTING_KEYS) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        sanitized[key] = patch[key];
      }
    }
  }
  return ipcRenderer.invoke(SETTINGS_UPDATE_CHANNEL, sanitized);
}

function resetSettings() {
  return ipcRenderer.invoke(SETTINGS_RESET_CHANNEL);
}

function getClipboardHistory() {
  return ipcRenderer.invoke(CLIPBOARD_GET_HISTORY_CHANNEL);
}

function onClipboardUpdate(callback) {
  if (typeof callback !== 'function') {
    throw new TypeError('onClipboardUpdate callback must be a function');
  }

  const listener = (_event, items) => {
    callback(items);
  };

  ipcRenderer.on(CLIPBOARD_UPDATE_CHANNEL, listener);
  return () => {
    ipcRenderer.removeListener(CLIPBOARD_UPDATE_CHANNEL, listener);
  };
}

function copyClipboardItem(id) {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return Promise.resolve({ ok: false, error: 'invalid_id' });
  }
  return ipcRenderer.invoke(CLIPBOARD_COPY_ITEM_CHANNEL, id);
}

function removeClipboardItem(id) {
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return Promise.resolve({ ok: false, error: 'invalid_id' });
  }
  return ipcRenderer.invoke(CLIPBOARD_REMOVE_ITEM_CHANNEL, id);
}

function clearClipboardHistory() {
  return ipcRenderer.invoke(CLIPBOARD_CLEAR_CHANNEL);
}

contextBridge.exposeInMainWorld(
  'topdock',
  Object.freeze({
    appName: APP_NAME,
    protocolVersion: PROTOCOL_VERSION,
    onVisibilityChange,
    setPanel,
    getTabs,
    onTabsUpdate,
    switchTab,
    getMedia,
    onMediaUpdate,
    sendMediaCommand,
    getSystemState,
    setVolume,
    setMuted,
    setBrightness,
    setWifi,
    setBluetooth,
    getWifiDetails,
    connectWifi,
    disconnectWifi,
    getBluetoothDevices,
    openSettingsPage,
    getSettings,
    updateSettings,
    resetSettings,
    getClipboardHistory,
    onClipboardUpdate,
    copyClipboardItem,
    removeClipboardItem,
    clearClipboardHistory,
  })
);
