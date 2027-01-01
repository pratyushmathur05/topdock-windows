'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const constants = require('../src/shared/constants');
const {
  isLocalWebSocketHost,
  isSpotifyWebUrl,
  createBridgeConfig,
} = require('../src/shared/validators');

test('shared constants match architecture invariants and are frozen', () => {
  assert.equal(constants.APP_NAME, 'TopDock');
  assert.equal(constants.PROTOCOL_VERSION, 1);
  assert.equal(constants.WS_HOST, '127.0.0.1');
  assert.equal(constants.WS_PORT, 38912);
  assert.equal(constants.WS_URL, 'ws://127.0.0.1:38912');
  assert.equal(constants.SPOTIFY_WEB_ORIGIN, 'https://open.spotify.com');

  assert.equal(constants.MEDIA_SOURCE_SPOTIFY_WEB, 'spotify-web');
  assert.deepEqual(constants.MEDIA_COMMANDS, {
    PLAY_PAUSE: 'play_pause',
    NEXT: 'next',
    PREVIOUS: 'previous',
  });
  assert.equal(Object.isFrozen(constants.MEDIA_COMMANDS), true);
  assert.equal(constants.MAX_MEDIA_TITLE_LENGTH, 100);
  assert.equal(constants.MAX_MEDIA_ARTIST_LENGTH, 100);

  assert.equal(constants.WS_MAX_PAYLOAD_BYTES, 65536);
  assert.equal(constants.WS_HEARTBEAT_INTERVAL_MS, 15000);
  assert.equal(constants.WS_RECONNECT_BASE_MS, 1000);
  assert.equal(constants.WS_RECONNECT_MAX_MS, 15000);
  assert.equal(constants.MAX_TABS_PER_SNAPSHOT, 50);
  assert.equal(constants.MAX_TAB_TITLE_LENGTH, 120);
  assert.equal(constants.MAX_TAB_HOST_LENGTH, 100);
  assert.equal(constants.TABS_UPDATE_DEBOUNCE_MS, 100);
  assert.deepEqual(constants.MESSAGE_TYPES, {
    HELLO: 'hello',
    HELLO_ACK: 'hello_ack',
    PING: 'ping',
    PONG: 'pong',
    TABS_UPDATE: 'tabs:update',
    TAB_SWITCH: 'tab:switch',
    MEDIA_UPDATE: 'media:update',
    MEDIA_COMMAND: 'media:command',
  });
  assert.equal(Object.isFrozen(constants.MESSAGE_TYPES), true);

  assert.equal(constants.DOCK_DEFAULT_WIDTH, 860);
  assert.equal(constants.DOCK_DEFAULT_HEIGHT, 80);
  assert.equal(constants.DOCK_POPOVER_EXTRA_HEIGHT, 88);
  assert.equal(constants.DOCK_SETTINGS_EXTRA_HEIGHT, 216);
  assert.equal(constants.DOCK_LIST_PANEL_EXTRA_HEIGHT, 240);
  assert.equal(constants.DOCK_TOP_OFFSET, 10);
  assert.equal(constants.DOCK_SIDE_MARGIN, 16);
  assert.equal(constants.DEFAULT_GLASS_OPACITY, 0.74);
  assert.equal(constants.DEFAULT_HOVER_TRIGGER_DELAY_MS, 150);
  assert.equal(constants.DEFAULT_AUTO_HIDE_DELAY_MS, 450);
  assert.equal(constants.DEFAULT_TRIGGER_HEIGHT_PX, 4);
  assert.equal(constants.DEFAULT_DOCK_KEEPALIVE_MARGIN_PX, 12);
  assert.equal(constants.DEFAULT_CURSOR_POLL_INTERVAL_MS, 50);
  assert.equal(constants.DOCK_SLIDE_ANIMATION_MS, 240);

  assert.equal(constants.SETTINGS_MIN_GLASS_OPACITY, 0.35);
  assert.equal(constants.SETTINGS_MAX_GLASS_OPACITY, 0.95);
  assert.equal(constants.SETTINGS_MIN_HOVER_DELAY_MS, 0);
  assert.equal(constants.SETTINGS_MAX_HOVER_DELAY_MS, 1000);
  assert.equal(constants.SETTINGS_MIN_AUTOHIDE_DELAY_MS, 100);
  assert.equal(constants.SETTINGS_MAX_AUTOHIDE_DELAY_MS, 2000);
  assert.equal(constants.SETTINGS_FILENAME, 'settings.json');
  assert.deepEqual(constants.DEFAULT_SETTINGS, {
    glassOpacity: 0.74,
    hoverTriggerDelayMs: 150,
    autoHideDelayMs: 450,
    launchAtStartup: false,
  });
  assert.equal(Object.isFrozen(constants.DEFAULT_SETTINGS), true);

  assert.equal(constants.CONTROL_MIN_LEVEL, 0);
  assert.equal(constants.CONTROL_MAX_LEVEL, 100);
  assert.equal(constants.CONTROL_WRITE_THROTTLE_MS, 100);
  assert.equal(constants.CONTROL_COMMAND_TIMEOUT_MS, 6000);
  assert.equal(constants.SYSTEM_STATE_REFRESH_COOLDOWN_MS, 5000);
  assert.deepEqual(constants.CONTROL_PANELS, {
    VOLUME: 'volume',
    BRIGHTNESS: 'brightness',
    WIFI: 'wifi',
    BLUETOOTH: 'bluetooth',
    CLIPBOARD: 'clipboard',
    SETTINGS: 'settings',
  });
  assert.equal(Object.isFrozen(constants.CONTROL_PANELS), true);
  assert.deepEqual(constants.RADIO_KINDS, {
    WIFI: 'wifi',
    BLUETOOTH: 'bluetooth',
  });
  assert.equal(Object.isFrozen(constants.RADIO_KINDS), true);
  assert.equal(constants.MAX_WIFI_NETWORKS, 25);
  assert.equal(constants.MAX_BLUETOOTH_DEVICES, 30);
  assert.equal(constants.MAX_CLIPBOARD_ITEMS, 25);
  assert.equal(constants.MAX_CLIPBOARD_TEXT_LENGTH, 5000);
  assert.equal(constants.CLIPBOARD_PREVIEW_MAX_LENGTH, 160);
  assert.equal(constants.CLIPBOARD_POLL_INTERVAL_MS, 750);
  assert.deepEqual(constants.MS_SETTINGS_URLS, {
    WIFI: 'ms-settings:network-wifi',
    BLUETOOTH: 'ms-settings:bluetooth',
  });
  assert.equal(Object.isFrozen(constants.MS_SETTINGS_URLS), true);

  assert.equal(constants.OVERLAY_LEVEL, 'screen-saver');
  assert.equal(constants.TRAY_TOOLTIP_ACTIVE, 'TopDock — Active');
  assert.equal(constants.TRAY_TOOLTIP_PAUSED, 'TopDock — Paused');

  assert.deepEqual(constants.IPC_CHANNELS, {
    DOCK_VISIBILITY: 'dock:visibility',
    DOCK_SET_PANEL: 'dock:set-panel',
    TABS_GET_CURRENT: 'tabs:get-current',
    TABS_UPDATE: 'tabs:update',
    TAB_SWITCH: 'tab:switch',
    MEDIA_GET_CURRENT: 'media:get-current',
    MEDIA_UPDATE: 'media:update',
    MEDIA_COMMAND: 'media:command',
    SYSTEM_GET_STATE: 'system:get-state',
    SYSTEM_SET_VOLUME: 'system:set-volume',
    SYSTEM_SET_MUTED: 'system:set-muted',
    SYSTEM_SET_BRIGHTNESS: 'system:set-brightness',
    SYSTEM_SET_WIFI: 'system:set-wifi',
    SYSTEM_SET_BLUETOOTH: 'system:set-bluetooth',
    SYSTEM_GET_WIFI_DETAILS: 'system:get-wifi-details',
    SYSTEM_CONNECT_WIFI: 'system:connect-wifi',
    SYSTEM_DISCONNECT_WIFI: 'system:disconnect-wifi',
    SYSTEM_GET_BLUETOOTH_DEVICES: 'system:get-bluetooth-devices',
    SYSTEM_OPEN_SETTINGS_PAGE: 'system:open-settings-page',
    SETTINGS_GET: 'settings:get',
    SETTINGS_UPDATE: 'settings:update',
    SETTINGS_RESET: 'settings:reset',
    CLIPBOARD_GET_HISTORY: 'clipboard:get-history',
    CLIPBOARD_COPY_ITEM: 'clipboard:copy-item',
    CLIPBOARD_REMOVE_ITEM: 'clipboard:remove-item',
    CLIPBOARD_CLEAR: 'clipboard:clear',
    CLIPBOARD_UPDATE: 'clipboard:update',
  });
  assert.equal(Object.isFrozen(constants.IPC_CHANNELS), true);

  assert.equal(Object.isFrozen(constants), true);
  assert.throws(() => {
    'use strict';
    constants.WS_HOST = '0.0.0.0';
  }, TypeError);
  assert.throws(() => {
    'use strict';
    constants.IPC_CHANNELS.DOCK_VISIBILITY = 'other';
  }, TypeError);
});

test('isLocalWebSocketHost accepts only exact loopback 127.0.0.1', () => {
  assert.equal(isLocalWebSocketHost('127.0.0.1'), true);

  const rejected = [
    'localhost',
    '0.0.0.0',
    '192.168.1.1',
    ' 127.0.0.1 ',
    '',
    null,
    undefined,
    123,
  ];

  for (const candidate of rejected) {
    assert.equal(
      isLocalWebSocketHost(candidate),
      false,
      `Expected ${String(candidate)} to be rejected`
    );
  }
});

test('isSpotifyWebUrl accepts only exact https://open.spotify.com origin', () => {
  assert.equal(isSpotifyWebUrl('https://open.spotify.com'), true);
  assert.equal(isSpotifyWebUrl('https://open.spotify.com/'), true);
  assert.equal(isSpotifyWebUrl('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC'), true);

  const rejected = [
    'http://open.spotify.com',
    'https://open.spotify.com.evil.com',
    'https://open.spotify.com.evil.com/track/123',
    'https://www.youtube.com/watch?v=1',
    'spotify:track:123',
    'not a url',
    '',
    null,
    undefined,
    123,
  ];

  for (const candidate of rejected) {
    assert.equal(
      isSpotifyWebUrl(candidate),
      false,
      `Expected ${String(candidate)} to be rejected`
    );
  }
});

test('createBridgeConfig returns frozen defaults and accepts valid overrides', () => {
  const defaultConfig = createBridgeConfig();
  assert.deepEqual(defaultConfig, {
    host: '127.0.0.1',
    port: 38912,
    url: 'ws://127.0.0.1:38912',
    protocolVersion: 1,
  });
  assert.equal(Object.isFrozen(defaultConfig), true);

  const customConfig = createBridgeConfig({ host: '127.0.0.1', port: 40000 });
  assert.deepEqual(customConfig, {
    host: '127.0.0.1',
    port: 40000,
    url: 'ws://127.0.0.1:40000',
    protocolVersion: 1,
  });
  assert.equal(Object.isFrozen(customConfig), true);
  assert.throws(() => {
    'use strict';
    customConfig.port = 12345;
  }, TypeError);
});

test('createBridgeConfig throws TypeError for non-loopback hosts', () => {
  for (const host of ['localhost', '0.0.0.0', '192.168.1.1', ' 127.0.0.1 ', '', null, 123]) {
    assert.throws(() => createBridgeConfig({ host }), TypeError);
  }
});

test('createBridgeConfig throws RangeError for invalid ports', () => {
  for (const port of [0, 65536, 3.14, '38912', -1, NaN, null]) {
    assert.throws(() => createBridgeConfig({ port }), RangeError);
  }
});
