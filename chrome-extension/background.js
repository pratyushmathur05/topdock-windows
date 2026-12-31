'use strict';

// TopDock Companion service worker — Task 4 WebSocket bridge + Task 5 tabs + Task 6 Spotify Web media.
// Keep these constants in sync with src/shared/constants.js.
const WS_URL = 'ws://127.0.0.1:38912';
const PROTOCOL_VERSION = 1;
const WS_HEARTBEAT_INTERVAL_MS = 15000;
const WS_RECONNECT_BASE_MS = 1000;
const WS_RECONNECT_MAX_MS = 15000;

const SPOTIFY_WEB_ORIGIN = 'https://open.spotify.com';
const MEDIA_SOURCE_SPOTIFY_WEB = 'spotify-web';
const MAX_MEDIA_TITLE_LENGTH = 100;
const MAX_MEDIA_ARTIST_LENGTH = 100;
const ALLOWED_MEDIA_COMMANDS = new Set(['play_pause', 'next', 'previous']);

const MAX_TABS_PER_SNAPSHOT = 50;
const MAX_TAB_TITLE_LENGTH = 120;
const MAX_TAB_HOST_LENGTH = 100;
const TABS_UPDATE_DEBOUNCE_MS = 100;

const MESSAGE_TYPES = Object.freeze({
  HELLO: 'hello',
  HELLO_ACK: 'hello_ack',
  PING: 'ping',
  PONG: 'pong',
  TABS_UPDATE: 'tabs:update',
  TAB_SWITCH: 'tab:switch',
  MEDIA_UPDATE: 'media:update',
  MEDIA_COMMAND: 'media:command',
});

const EMPTY_MEDIA_STATE = Object.freeze({
  active: false,
  isPlaying: false,
  title: '',
  artist: '',
  source: MEDIA_SOURCE_SPOTIFY_WEB,
  origin: SPOTIFY_WEB_ORIGIN,
});

let socket = null;
let heartbeatTimer = null;
let reconnectTimer = null;
let tabsSyncTimer = null;
let reconnectAttempt = 0;
let trackedWindowId = null;

const spotifyTabs = new Map();

function getExtensionVersion() {
  if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.getManifest === 'function') {
    return chrome.runtime.getManifest().version;
  }
  return '0.1.0';
}

function isPositiveSafeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isSpotifyWebUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return false;
  }

  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' && parsed.origin === SPOTIFY_WEB_ORIGIN;
  } catch {
    return false;
  }
}

function sanitizeTabHost(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return '';
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.hostname.toLowerCase().slice(0, MAX_TAB_HOST_LENGTH);
  } catch {
    return '';
  }
}

function computeReconnectDelayMs(attempt) {
  return Math.min(WS_RECONNECT_MAX_MS, WS_RECONNECT_BASE_MS * 2 ** attempt);
}

function clearHeartbeat() {
  if (heartbeatTimer !== null) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function clearReconnectTimer() {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function clearTabsSyncTimer() {
  if (tabsSyncTimer !== null) {
    clearTimeout(tabsSyncTimer);
    tabsSyncTimer = null;
  }
}

function sendMessage(type, payload = {}) {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return false;
  }
  socket.send(
    JSON.stringify({
      v: PROTOCOL_VERSION,
      type,
      payload,
    })
  );
  return true;
}

function selectPreferredMediaTab() {
  const candidates = [];
  for (const entry of spotifyTabs.values()) {
    if (entry.active && (entry.isPlaying || entry.title.length > 0)) {
      candidates.push(entry);
    }
  }
  if (candidates.length === 0) {
    return null;
  }
  candidates.sort(
    (a, b) =>
      Number(b.isPlaying) - Number(a.isPlaying) ||
      b.updatedAt - a.updatedAt ||
      b.tabId - a.tabId
  );
  return candidates[0];
}

function pushMediaState() {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  const preferred = selectPreferredMediaTab();
  if (!preferred) {
    sendMessage(MESSAGE_TYPES.MEDIA_UPDATE, EMPTY_MEDIA_STATE);
    return;
  }

  sendMessage(MESSAGE_TYPES.MEDIA_UPDATE, {
    active: true,
    isPlaying: preferred.isPlaying,
    title: preferred.title,
    artist: preferred.artist,
    source: MEDIA_SOURCE_SPOTIFY_WEB,
    origin: SPOTIFY_WEB_ORIGIN,
  });
}

async function handleMediaCommand(payload) {
  if (!payload || typeof payload !== 'object') {
    return;
  }

  const { command } = payload;
  if (!ALLOWED_MEDIA_COMMANDS.has(command)) {
    return;
  }

  if (typeof chrome === 'undefined' || !chrome.tabs) {
    return;
  }

  const target = selectPreferredMediaTab();
  if (!target) {
    return;
  }

  try {
    await chrome.tabs.sendMessage(target.tabId, {
      type: 'spotify:command',
      command,
    });
  } catch {
    spotifyTabs.delete(target.tabId);
    pushMediaState();
  }
}

function startHeartbeat() {
  clearHeartbeat();
  heartbeatTimer = setInterval(() => {
    sendMessage(MESSAGE_TYPES.PING, { clientTimeMs: Date.now() });
  }, WS_HEARTBEAT_INTERVAL_MS);
}

function scheduleReconnect() {
  if (reconnectTimer !== null) {
    return;
  }
  const delayMs = computeReconnectDelayMs(reconnectAttempt);
  reconnectAttempt += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connect();
  }, delayMs);
}

async function resolveTrackedWindow() {
  if (typeof chrome === 'undefined' || !chrome.windows) {
    return null;
  }

  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    if (win && win.type === 'normal' && isPositiveSafeInteger(win.id)) {
      trackedWindowId = win.id;
      return trackedWindowId;
    }
  } catch {
    // No normal Chrome windows currently available.
  }

  trackedWindowId = null;
  return null;
}

async function pushTabsSnapshot() {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    return;
  }

  if (trackedWindowId === null) {
    await resolveTrackedWindow();
  }

  if (trackedWindowId === null) {
    sendMessage(MESSAGE_TYPES.TABS_UPDATE, { windowId: null, tabs: [] });
    return;
  }

  const targetWindowId = trackedWindowId;
  let rawTabs;
  try {
    rawTabs = await chrome.tabs.query({ windowId: targetWindowId });
  } catch {
    trackedWindowId = null;
    await resolveTrackedWindow();
    if (trackedWindowId === null) {
      sendMessage(MESSAGE_TYPES.TABS_UPDATE, { windowId: null, tabs: [] });
    }
    return;
  }

  const tabs = rawTabs
    .filter((tab) => isPositiveSafeInteger(tab.id) && tab.windowId === targetWindowId)
    .map((tab, i) => ({
      id: tab.id,
      windowId: tab.windowId,
      title: typeof tab.title === 'string' ? tab.title.trim().slice(0, MAX_TAB_TITLE_LENGTH) : '',
      host: sanitizeTabHost(tab.url),
      active: Boolean(tab.active),
      pinned: Boolean(tab.pinned),
      index: Number.isInteger(tab.index) && tab.index >= 0 ? tab.index : i,
    }))
    .sort((a, b) => a.index - b.index || a.id - b.id)
    .slice(0, MAX_TABS_PER_SNAPSHOT);

  sendMessage(MESSAGE_TYPES.TABS_UPDATE, {
    windowId: targetWindowId,
    tabs,
  });
}

function scheduleTabsSync(immediate = false) {
  clearTabsSyncTimer();
  if (immediate) {
    pushTabsSnapshot();
    return;
  }
  tabsSyncTimer = setTimeout(() => {
    tabsSyncTimer = null;
    pushTabsSnapshot();
  }, TABS_UPDATE_DEBOUNCE_MS);
}

async function handleTabSwitch(payload) {
  if (!payload || typeof payload !== 'object') {
    return;
  }

  const { tabId, windowId } = payload;
  if (!isPositiveSafeInteger(tabId) || !isPositiveSafeInteger(windowId)) {
    return;
  }

  if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.windows) {
    return;
  }

  try {
    await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(windowId, { focused: true });
    trackedWindowId = windowId;
    scheduleTabsSync(true);
  } catch {
    // Tab or window may have closed before switch arrived; refresh snapshot safely.
    scheduleTabsSync(true);
  }
}

function handleMessage(rawData) {
  let parsed;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return;
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return;
  }
  if (parsed.v !== PROTOCOL_VERSION || typeof parsed.type !== 'string') {
    return;
  }

  if (parsed.type === MESSAGE_TYPES.HELLO_ACK) {
    console.info('[TopDock] Bridge handshake complete:', parsed.payload);
    scheduleTabsSync(true);
    pushMediaState();
  } else if (parsed.type === MESSAGE_TYPES.TAB_SWITCH) {
    handleTabSwitch(parsed.payload);
  } else if (parsed.type === MESSAGE_TYPES.MEDIA_COMMAND) {
    handleMediaCommand(parsed.payload);
  } else if (parsed.type === MESSAGE_TYPES.PONG) {
    // Keepalive acknowledged.
  }
}

function connect() {
  if (
    socket !== null &&
    (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN)
  ) {
    return;
  }

  clearReconnectTimer();

  let nextSocket;
  try {
    nextSocket = new WebSocket(WS_URL);
  } catch {
    scheduleReconnect();
    return;
  }

  socket = nextSocket;

  nextSocket.addEventListener('open', () => {
    if (socket !== nextSocket) {
      return;
    }
    reconnectAttempt = 0;
    sendMessage(MESSAGE_TYPES.HELLO, {
      client: 'chrome-extension',
      extensionVersion: getExtensionVersion(),
    });
    startHeartbeat();
  });

  nextSocket.addEventListener('message', (event) => {
    if (typeof event.data === 'string') {
      handleMessage(event.data);
    }
  });

  nextSocket.addEventListener('close', () => {
    if (socket === nextSocket) {
      socket = null;
    }
    clearHeartbeat();
    clearTabsSyncTimer();
    scheduleReconnect();
  });

  nextSocket.addEventListener('error', () => {
    // Close event follows on failure and schedules reconnect.
  });
}

function registerBrowserListeners() {
  if (typeof chrome === 'undefined') {
    return;
  }

  if (chrome.runtime) {
    chrome.runtime.onInstalled.addListener(() => {
      connect();
      resolveTrackedWindow().then(() => scheduleTabsSync(true));
    });
    chrome.runtime.onStartup.addListener(() => {
      connect();
      resolveTrackedWindow().then(() => scheduleTabsSync(true));
    });
    chrome.runtime.onMessage.addListener((message, sender) => {
      // Strict defense-in-depth: accept media messages ONLY from https://open.spotify.com tabs.
      if (!sender || !sender.tab || !isPositiveSafeInteger(sender.tab.id)) {
        return;
      }
      if (!isSpotifyWebUrl(sender.tab.url)) {
        return;
      }
      if (!message || typeof message !== 'object') {
        return;
      }

      const tabId = sender.tab.id;
      if (message.type === 'spotify:clear') {
        if (spotifyTabs.delete(tabId)) {
          pushMediaState();
        }
        return;
      }

      if (message.type === 'spotify:state' && message.state && typeof message.state === 'object') {
        const title =
          typeof message.state.title === 'string'
            ? message.state.title.trim().slice(0, MAX_MEDIA_TITLE_LENGTH)
            : '';
        const artist =
          typeof message.state.artist === 'string'
            ? message.state.artist.trim().slice(0, MAX_MEDIA_ARTIST_LENGTH)
            : '';
        const isPlaying = Boolean(message.state.isPlaying);
        const active = Boolean(message.state.active) && (isPlaying || title.length > 0);

        if (!active) {
          if (spotifyTabs.delete(tabId)) {
            pushMediaState();
          }
          return;
        }

        spotifyTabs.set(tabId, {
          tabId,
          updatedAt: Date.now(),
          active: true,
          isPlaying,
          title,
          artist,
        });
        pushMediaState();
      }
    });
  }

  if (chrome.windows) {
    chrome.windows.onFocusChanged.addListener(async (windowId) => {
      if (windowId === chrome.windows.WINDOW_ID_NONE || !isPositiveSafeInteger(windowId)) {
        return;
      }

      try {
        const win = await chrome.windows.get(windowId);
        if (win && win.type === 'normal' && win.id !== trackedWindowId) {
          trackedWindowId = win.id;
          scheduleTabsSync(true);
        }
      } catch {
        // Window closed between event and lookup.
      }
    });

    chrome.windows.onRemoved.addListener(async (windowId) => {
      if (windowId !== trackedWindowId) {
        return;
      }
      trackedWindowId = null;
      await resolveTrackedWindow();
      scheduleTabsSync(true);
    });
  }

  if (chrome.tabs) {
    chrome.tabs.onCreated.addListener((tab) => {
      if (tab && tab.windowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
      if (spotifyTabs.delete(tabId)) {
        pushMediaState();
      }
      if (removeInfo && removeInfo.windowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (changeInfo && typeof changeInfo.url === 'string' && !isSpotifyWebUrl(changeInfo.url)) {
        if (spotifyTabs.delete(tabId)) {
          pushMediaState();
        }
      }
      if (!tab || tab.windowId !== trackedWindowId) {
        return;
      }
      if (
        changeInfo &&
        (changeInfo.title !== undefined ||
          changeInfo.url !== undefined ||
          changeInfo.pinned !== undefined ||
          changeInfo.status === 'complete')
      ) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onActivated.addListener((activeInfo) => {
      if (activeInfo && activeInfo.windowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onMoved.addListener((_tabId, moveInfo) => {
      if (moveInfo && moveInfo.windowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onAttached.addListener((_tabId, attachInfo) => {
      if (attachInfo && attachInfo.newWindowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
    chrome.tabs.onDetached.addListener((_tabId, detachInfo) => {
      if (detachInfo && detachInfo.oldWindowId === trackedWindowId) {
        scheduleTabsSync();
      }
    });
  }
}

registerBrowserListeners();
resolveTrackedWindow();
connect();
