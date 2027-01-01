'use strict';

const path = require('node:path');
const { app, BrowserWindow, Menu, Tray, clipboard, ipcMain, nativeImage, screen, shell } = require('electron');
const {
  APP_NAME,
  CLIPBOARD_POLL_INTERVAL_MS,
  DEFAULT_CURSOR_POLL_INTERVAL_MS,
  DEFAULT_SETTINGS,
  DOCK_SLIDE_ANIMATION_MS,
  IPC_CHANNELS,
  MESSAGE_TYPES,
  OVERLAY_LEVEL,
  SETTINGS_FILENAME,
} = require('../shared/constants');
const { computeDockBounds, isPointInDockZone } = require('../shared/dockGeometry');
const { createHoverStateMachine } = require('../shared/hoverStateMachine');
const {
  buildDockWindowOptions,
  getTrayTooltip,
  buildTrayMenuTemplate,
  shouldAcceptHoverStep,
} = require('../shared/overlayConfig');
const {
  normalizeTabsPayload,
  createTabSwitchPayload,
} = require('../shared/tabsProtocol');
const {
  EMPTY_MEDIA_STATE,
  normalizeMediaPayload,
  createMediaCommandPayload,
} = require('../shared/mediaProtocol');
const {
  normalizePanelName,
  getPopoverDockHeight,
} = require('../shared/systemControls');
const { resolveMsSettingsUrl } = require('../shared/networkPanels');
const { createClipboardHistory } = require('../shared/clipboardHistory');
const { mergeSettings } = require('../shared/settingsSchema');
const { createBridgeServer } = require('./bridgeServer');
const { createSystemControlsService } = require('./systemControlsService');
const { createSettingsStore, applyStartupSetting } = require('./settingsStore');
const { installExtensionToFolder } = require('./extensionInstaller');

// Architecture invariant: native Windows taskbar is never modified or hidden.
// TopDock only sets skipTaskbar: true on its own overlay window.

const PRELOAD_PATH = path.join(__dirname, '..', 'preload', 'index.js');
const RENDERER_PATH = path.join(__dirname, '..', 'renderer', 'index.html');
const TRAY_ICON_PATH = path.join(__dirname, '..', '..', 'assets', 'tray-icon.png');
const EMPTY_TABS_SNAPSHOT = Object.freeze({ windowId: null, tabs: Object.freeze([]) });

let mainWindow = null;
let tray = null;
let bridgeServer = null;
let settingsStore = null;
let dockBounds = null;
let pollTimer = null;
let clipboardPollTimer = null;
let hideTimer = null;
let lastClipboardText = '';
let dockVisible = false;
let hoverPaused = false;
let manualOpen = false;
let isQuitting = false;
let bridgeStopped = false;
let shutdownPromise = null;
let screenListenersAttached = false;
let ipcHandlersRegistered = false;
let activePanel = null;
let latestTabsSnapshot = EMPTY_TABS_SNAPSHOT;
let latestMediaState = EMPTY_MEDIA_STATE;
let currentSettings = DEFAULT_SETTINGS;
let lastStartupStatus = Object.freeze({ applied: false, reason: 'dev_mode' });

let hoverMachine = createHoverStateMachine({
  hoverTriggerDelayMs: currentSettings.hoverTriggerDelayMs,
  autoHideDelayMs: currentSettings.autoHideDelayMs,
});
const systemControls = createSystemControlsService();
const clipboardHistory = createClipboardHistory();

function buildSettingsResponse(settings, startupStatus, saved = true) {
  return Object.freeze({
    settings,
    startup: startupStatus,
    saved: Boolean(saved),
  });
}

function applySettingsSideEffects(nextSettings, { updateStartup = false } = {}) {
  hoverMachine = createHoverStateMachine({
    hoverTriggerDelayMs: nextSettings.hoverTriggerDelayMs,
    autoHideDelayMs: nextSettings.autoHideDelayMs,
  });

  if (dockVisible) {
    hoverMachine.reveal();
  }

  if (updateStartup) {
    lastStartupStatus = applyStartupSetting({
      appImpl: app,
      isPackaged: app.isPackaged,
      openAtLogin: nextSettings.launchAtStartup,
    });
  }
}

function clearHideTimer() {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function stopPolling() {
  if (pollTimer !== null) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (clipboardPollTimer !== null) {
    clearInterval(clipboardPollTimer);
    clipboardPollTimer = null;
  }
  clearHideTimer();
}

function publishClipboardHistory(items = clipboardHistory.getItems()) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.CLIPBOARD_UPDATE, items);
  }
}

function pollClipboard() {
  let currentText;
  try {
    currentText = clipboard.readText();
  } catch {
    return;
  }

  if (typeof currentText !== 'string' || currentText === lastClipboardText) {
    return;
  }

  lastClipboardText = currentText;
  const result = clipboardHistory.add(currentText);
  if (result.changed) {
    publishClipboardHistory(result.items);
  }
}

function startClipboardPolling() {
  if (clipboardPollTimer !== null) {
    return;
  }
  pollClipboard();
  clipboardPollTimer = setInterval(pollClipboard, CLIPBOARD_POLL_INTERVAL_MS);
}

function destroyTray() {
  if (tray !== null && !tray.isDestroyed()) {
    tray.destroy();
  }
  tray = null;
}

function applyDockBounds(panel = activePanel) {
  const displayBounds = screen.getPrimaryDisplay().bounds;
  dockBounds = computeDockBounds(displayBounds, {
    height: getPopoverDockHeight(panel),
  });

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBounds(dockBounds);
  }
}

function updateDockBounds() {
  applyDockBounds(activePanel);
}

function detachScreenListeners() {
  if (!screenListenersAttached) {
    return;
  }
  screen.removeListener('display-metrics-changed', updateDockBounds);
  screen.removeListener('display-added', updateDockBounds);
  screen.removeListener('display-removed', updateDockBounds);
  screenListenersAttached = false;
}

function attachScreenListeners() {
  if (screenListenersAttached) {
    return;
  }
  screen.on('display-metrics-changed', updateDockBounds);
  screen.on('display-added', updateDockBounds);
  screen.on('display-removed', updateDockBounds);
  screenListenersAttached = true;
}

function publishTabsSnapshot(snapshot) {
  latestTabsSnapshot = snapshot;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.TABS_UPDATE, latestTabsSnapshot);
  }
}

function publishMediaState(state) {
  latestMediaState = state;
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.MEDIA_UPDATE, latestMediaState);
  }
}

function handleBridgeMessage(message) {
  if (message.type === MESSAGE_TYPES.TABS_UPDATE) {
    const result = normalizeTabsPayload(message.payload);
    if (result.ok) {
      publishTabsSnapshot(result.snapshot);
    }
  } else if (message.type === MESSAGE_TYPES.MEDIA_UPDATE) {
    const result = normalizeMediaPayload(message.payload);
    if (result.ok) {
      publishMediaState(result.state);
    }
  }
}

function handleBridgeStatusChange(status) {
  updateTrayMenu();
  if (status.clientCount === 0) {
    publishTabsSnapshot(EMPTY_TABS_SNAPSHOT);
    publishMediaState(EMPTY_MEDIA_STATE);
  }
}

function isTrustedSender(event) {
  return Boolean(
    mainWindow &&
      !mainWindow.isDestroyed() &&
      event &&
      event.sender === mainWindow.webContents
  );
}

function registerIpcHandlers() {
  if (ipcHandlersRegistered) {
    return;
  }

  ipcMain.handle(IPC_CHANNELS.TABS_GET_CURRENT, (event) => {
    if (!isTrustedSender(event)) {
      return EMPTY_TABS_SNAPSHOT;
    }
    return latestTabsSnapshot;
  });

  ipcMain.on(IPC_CHANNELS.TAB_SWITCH, (event, rawPayload) => {
    if (!isTrustedSender(event) || !bridgeServer) {
      return;
    }

    let switchPayload;
    try {
      switchPayload = createTabSwitchPayload(rawPayload);
    } catch {
      return;
    }

    bridgeServer.broadcast(MESSAGE_TYPES.TAB_SWITCH, switchPayload);
  });

  ipcMain.handle(IPC_CHANNELS.MEDIA_GET_CURRENT, (event) => {
    if (!isTrustedSender(event)) {
      return EMPTY_MEDIA_STATE;
    }
    return latestMediaState;
  });

  ipcMain.on(IPC_CHANNELS.MEDIA_COMMAND, (event, rawCommand) => {
    if (!isTrustedSender(event) || !bridgeServer) {
      return;
    }

    let commandPayload;
    try {
      commandPayload = createMediaCommandPayload(rawCommand);
    } catch {
      return;
    }

    bridgeServer.broadcast(MESSAGE_TYPES.MEDIA_COMMAND, commandPayload);
  });

  ipcMain.handle(IPC_CHANNELS.DOCK_SET_PANEL, (event, rawPanel) => {
    if (!isTrustedSender(event)) {
      return { panel: activePanel };
    }
    const nextPanel = normalizePanelName(rawPanel);
    if (!dockVisible && nextPanel !== null) {
      activePanel = null;
      applyDockBounds(null);
      return { panel: null };
    }
    activePanel = nextPanel;
    applyDockBounds(activePanel);
    return { panel: activePanel };
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_STATE, (event) => {
    if (!isTrustedSender(event)) {
      return null;
    }
    return systemControls.getState();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_VOLUME, (event, level) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.setVolume(level);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_MUTED, (event, muted) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.setMuted(muted);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_BRIGHTNESS, (event, level) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.setBrightness(level);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_WIFI, (event, enabled) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.setWifi(enabled);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_SET_BLUETOOTH, (event, enabled) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.setBluetooth(enabled);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_WIFI_DETAILS, (event) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender', networks: [] };
    }
    return systemControls.getWifiDetails();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_CONNECT_WIFI, (event, ssid) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.connectWifi(ssid);
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_DISCONNECT_WIFI, (event) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    return systemControls.disconnectWifi();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_GET_BLUETOOTH_DEVICES, (event) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender', devices: [] };
    }
    return systemControls.getBluetoothDevices();
  });

  ipcMain.handle(IPC_CHANNELS.SYSTEM_OPEN_SETTINGS_PAGE, async (event, target) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    let url;
    try {
      url = resolveMsSettingsUrl(target);
    } catch (err) {
      return { ok: false, error: err.message };
    }
    try {
      await shell.openExternal(url);
      return { ok: true, url };
    } catch (err) {
      return { ok: false, error: err.message || 'open_failed' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, (event) => {
    if (!isTrustedSender(event)) {
      return buildSettingsResponse(DEFAULT_SETTINGS, lastStartupStatus);
    }
    return buildSettingsResponse(currentSettings, lastStartupStatus);
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (event, patch) => {
    if (!isTrustedSender(event)) {
      return buildSettingsResponse(currentSettings, lastStartupStatus, false);
    }
    const prevStartup = currentSettings.launchAtStartup;
    const nextSettings = mergeSettings(currentSettings, patch);
    const saveResult = settingsStore
      ? settingsStore.save(nextSettings)
      : { ok: false, settings: nextSettings };

    if (saveResult.ok) {
      currentSettings = saveResult.settings;
      const shouldUpdateStartup =
        patch !== null &&
        typeof patch === 'object' &&
        patch.launchAtStartup !== undefined &&
        currentSettings.launchAtStartup !== prevStartup;
      applySettingsSideEffects(currentSettings, { updateStartup: shouldUpdateStartup });
    }

    return buildSettingsResponse(currentSettings, lastStartupStatus, saveResult.ok);
  });

  ipcMain.handle(IPC_CHANNELS.SETTINGS_RESET, (event) => {
    if (!isTrustedSender(event)) {
      return buildSettingsResponse(currentSettings, lastStartupStatus, false);
    }
    const saveResult = settingsStore
      ? settingsStore.save(DEFAULT_SETTINGS)
      : { ok: false, settings: DEFAULT_SETTINGS };

    if (saveResult.ok) {
      currentSettings = saveResult.settings;
      applySettingsSideEffects(currentSettings, { updateStartup: app.isPackaged });
    }

    return buildSettingsResponse(currentSettings, lastStartupStatus, saveResult.ok);
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_GET_HISTORY, (event) => {
    if (!isTrustedSender(event)) {
      return Object.freeze([]);
    }
    return clipboardHistory.getItems();
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_COPY_ITEM, (event, id) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: 'untrusted_sender' };
    }
    const item = clipboardHistory.getById(id);
    if (!item) {
      return { ok: false, error: 'not_found' };
    }
    try {
      clipboard.writeText(item.text);
      lastClipboardText = item.text;
      const result = clipboardHistory.add(item.text);
      if (result.changed) {
        publishClipboardHistory(result.items);
      }
      return { ok: true, id: item.id };
    } catch (err) {
      return { ok: false, error: err.message || 'copy_failed' };
    }
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_REMOVE_ITEM, (event, id) => {
    if (!isTrustedSender(event)) {
      return { ok: false, items: Object.freeze([]) };
    }
    const result = clipboardHistory.remove(id);
    if (result.removed) {
      publishClipboardHistory(result.items);
    }
    return { ok: true, removed: result.removed, items: result.items };
  });

  ipcMain.handle(IPC_CHANNELS.CLIPBOARD_CLEAR, (event) => {
    if (!isTrustedSender(event)) {
      return { ok: false, items: Object.freeze([]) };
    }
    const result = clipboardHistory.clear();
    if (result.cleared) {
      publishClipboardHistory(result.items);
    }
    return { ok: true, cleared: result.cleared, items: result.items };
  });

  ipcHandlersRegistered = true;
}

function removeIpcHandlers() {
  if (!ipcHandlersRegistered) {
    return;
  }
  ipcMain.removeHandler(IPC_CHANNELS.TABS_GET_CURRENT);
  ipcMain.removeAllListeners(IPC_CHANNELS.TAB_SWITCH);
  ipcMain.removeHandler(IPC_CHANNELS.MEDIA_GET_CURRENT);
  ipcMain.removeAllListeners(IPC_CHANNELS.MEDIA_COMMAND);
  ipcMain.removeHandler(IPC_CHANNELS.DOCK_SET_PANEL);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_GET_STATE);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_SET_VOLUME);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_SET_MUTED);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_SET_BRIGHTNESS);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_SET_WIFI);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_SET_BLUETOOTH);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_GET_WIFI_DETAILS);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_CONNECT_WIFI);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_DISCONNECT_WIFI);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_GET_BLUETOOTH_DEVICES);
  ipcMain.removeHandler(IPC_CHANNELS.SYSTEM_OPEN_SETTINGS_PAGE);
  ipcMain.removeHandler(IPC_CHANNELS.SETTINGS_GET);
  ipcMain.removeHandler(IPC_CHANNELS.SETTINGS_UPDATE);
  ipcMain.removeHandler(IPC_CHANNELS.SETTINGS_RESET);
  ipcMain.removeHandler(IPC_CHANNELS.CLIPBOARD_GET_HISTORY);
  ipcMain.removeHandler(IPC_CHANNELS.CLIPBOARD_COPY_ITEM);
  ipcMain.removeHandler(IPC_CHANNELS.CLIPBOARD_REMOVE_ITEM);
  ipcMain.removeHandler(IPC_CHANNELS.CLIPBOARD_CLEAR);
  ipcHandlersRegistered = false;
}

function assertOverlayZOrder(win) {
  if (!win || win.isDestroyed()) {
    return;
  }
  win.setAlwaysOnTop(true, OVERLAY_LEVEL);
  if (typeof win.moveTop === 'function') {
    win.moveTop();
  }
}

function openExtensionSetup() {
  const sourceDir = app.isPackaged
    ? path.join(process.resourcesPath, 'chrome-extension')
    : path.join(__dirname, '..', '..', 'chrome-extension');
  const targetDir = path.join(app.getPath('userData'), 'chrome-extension');
  const result = installExtensionToFolder({ sourceDir, targetDir });

  if (!result.ok) {
    console.error('[TopDock] Failed to prepare Chrome extension folder:', result.error);
    return;
  }

  shell.openPath(targetDir).catch((err) => {
    console.error('[TopDock] Failed to open Chrome extension folder:', err);
  });
}

function updateTrayMenu() {
  if (tray === null || tray.isDestroyed()) {
    return;
  }

  const bridgeClientCount = bridgeServer ? bridgeServer.getStatus().clientCount : 0;

  tray.setToolTip(getTrayTooltip(hoverPaused));
  const menu = Menu.buildFromTemplate(
    buildTrayMenuTemplate({
      dockVisible,
      hoverPaused,
      bridgeClientCount,
      appName: APP_NAME,
      onToggleDock: toggleDock,
      onToggleHoverPaused: toggleHoverPaused,
      onOpenExtensionSetup: openExtensionSetup,
      onQuit: quitApp,
    })
  );
  tray.setContextMenu(menu);
}

function showDock({ manual = false } = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  clearHideTimer();
  manualOpen = Boolean(manual);
  dockVisible = true;
  hoverMachine.reveal();

  assertOverlayZOrder(mainWindow);
  mainWindow.showInactive();
  if (typeof mainWindow.moveTop === 'function') {
    mainWindow.moveTop();
  }
  mainWindow.webContents.send(IPC_CHANNELS.DOCK_VISIBILITY, { visible: true });
  updateTrayMenu();
}

function hideDock({ immediate = false } = {}) {
  manualOpen = false;
  dockVisible = false;
  activePanel = null;
  hoverMachine.reset();
  clearHideTimer();

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(IPC_CHANNELS.DOCK_VISIBILITY, { visible: false });
    if (immediate) {
      mainWindow.hide();
      applyDockBounds(null);
    } else {
      hideTimer = setTimeout(() => {
        hideTimer = null;
        if (!dockVisible && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.hide();
          applyDockBounds(null);
        }
      }, DOCK_SLIDE_ANIMATION_MS);
    }
  }

  updateTrayMenu();
}

function toggleDock() {
  if (dockVisible) {
    hideDock();
  } else {
    showDock({ manual: true });
  }
}

function toggleHoverPaused() {
  hoverPaused = !hoverPaused;
  if (hoverPaused) {
    hoverMachine.reset();
  }
  updateTrayMenu();
}

function beginShutdown() {
  isQuitting = true;
  stopPolling();
  detachScreenListeners();
  removeIpcHandlers();
  destroyTray();

  if (shutdownPromise === null) {
    shutdownPromise = (bridgeServer ? bridgeServer.stop() : Promise.resolve())
      .catch((err) => {
        console.error('[TopDock] Failed to stop WebSocket bridge:', err);
      })
      .finally(() => {
        bridgeStopped = true;
      });
  }

  return shutdownPromise;
}

function quitApp() {
  app.quit();
}

function pollCursor() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  const displayBounds = screen.getPrimaryDisplay().bounds;
  const cursor = screen.getCursorScreenPoint();

  if (manualOpen) {
    // Once the cursor moves onto a manually opened dock (e.g., opened from the tray
    // icon or second-instance launch), hand control back so it auto-hides when left.
    if (isPointInDockZone(cursor, dockBounds)) {
      manualOpen = false;
      hoverMachine.reveal();
    } else {
      return;
    }
  }

  if (!shouldAcceptHoverStep({ hoverPaused, manualOpen })) {
    return;
  }

  const result = hoverMachine.step({
    cursor,
    displayBounds,
    dockBounds,
    nowMs: Date.now(),
  });

  if (result.visible !== dockVisible) {
    if (result.visible) {
      showDock({ manual: false });
    } else {
      hideDock({ immediate: false });
    }
  } else if (!result.visible && hideTimer === null && mainWindow.isVisible()) {
    hideDock({ immediate: false });
  }
}

function startPolling() {
  if (pollTimer !== null) {
    return;
  }
  pollTimer = setInterval(pollCursor, DEFAULT_CURSOR_POLL_INTERVAL_MS);
}

function createTray() {
  const trayIcon = nativeImage.createFromPath(TRAY_ICON_PATH);
  if (trayIcon.isEmpty()) {
    throw new Error(`Tray icon failed to load or is empty: ${TRAY_ICON_PATH}`);
  }

  tray = new Tray(trayIcon);
  tray.on('click', toggleDock);
  updateTrayMenu();
}

function createDockWindow() {
  dockBounds = computeDockBounds(screen.getPrimaryDisplay().bounds);
  hoverMachine.reset();
  dockVisible = false;
  manualOpen = false;

  const win = new BrowserWindow(buildDockWindowOptions(dockBounds, PRELOAD_PATH));

  win.setAlwaysOnTop(true, OVERLAY_LEVEL);
  if (typeof win.setVisibleOnAllWorkspaces === 'function') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }
  win.setFocusable(false);

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideDock({ immediate: true });
    }
  });

  win.webContents.once('did-finish-load', () => {
    win.webContents.send(IPC_CHANNELS.DOCK_VISIBILITY, { visible: false });
    startPolling();
    startClipboardPolling();
  });

  win.once('closed', () => {
    stopPolling();
    if (mainWindow === win) {
      mainWindow = null;
    }
  });

  win.loadFile(RENDERER_PATH);
  return win;
}

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
} else {
  bridgeServer = createBridgeServer({
    onMessage: handleBridgeMessage,
    onStatusChange: handleBridgeStatusChange,
  });

  app.on('second-instance', () => {
    if (isQuitting || !mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    showDock({ manual: false });
  });

  app.whenReady().then(() => {
    settingsStore = createSettingsStore({
      filePath: path.join(app.getPath('userData'), SETTINGS_FILENAME),
    });
    const loaded = settingsStore.load();
    currentSettings = loaded.settings;
    if (loaded.warning) {
      console.warn('[TopDock]', loaded.warning);
    }
    applySettingsSideEffects(currentSettings, { updateStartup: app.isPackaged });
    if (!app.isPackaged) {
      lastStartupStatus = applyStartupSetting({
        appImpl: app,
        isPackaged: false,
        openAtLogin: currentSettings.launchAtStartup,
      });
    }

    attachScreenListeners();
    registerIpcHandlers();
    mainWindow = createDockWindow();
    createTray();

    bridgeServer.start().catch((err) => {
      console.error('[TopDock] WebSocket bridge failed to start:', err.message);
    });
  });

  app.on('before-quit', (event) => {
    if (bridgeStopped) {
      return;
    }
    event.preventDefault();
    beginShutdown().then(() => {
      app.quit();
    });
  });

  app.on('window-all-closed', () => {
    if (isQuitting) {
      app.quit();
    }
  });
}
