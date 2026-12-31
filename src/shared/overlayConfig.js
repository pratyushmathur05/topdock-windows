'use strict';

const {
  APP_NAME,
  TRAY_TOOLTIP_ACTIVE,
  TRAY_TOOLTIP_PAUSED,
} = require('./constants');

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Builds frozen BrowserWindow options for the non-focus-stealing F11 overlay dock.
 */
function buildDockWindowOptions(dockBounds, preloadPath) {
  if (
    !dockBounds ||
    typeof dockBounds !== 'object' ||
    !isFiniteNumber(dockBounds.x) ||
    !isFiniteNumber(dockBounds.y)
  ) {
    throw new TypeError('dockBounds must have finite numeric x and y coordinates');
  }

  if (
    !isFiniteNumber(dockBounds.width) ||
    !isFiniteNumber(dockBounds.height) ||
    dockBounds.width <= 0 ||
    dockBounds.height <= 0
  ) {
    throw new RangeError('dockBounds width and height must be positive finite numbers');
  }

  if (typeof preloadPath !== 'string' || preloadPath.trim().length === 0) {
    throw new TypeError('preloadPath must be a non-empty string');
  }

  return Object.freeze({
    x: dockBounds.x,
    y: dockBounds.y,
    width: dockBounds.width,
    height: dockBounds.height,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    show: false,
    focusable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    webPreferences: Object.freeze({
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: preloadPath,
    }),
  });
}

/**
 * Returns the tray icon tooltip reflecting whether hover auto-reveal is paused.
 */
function getTrayTooltip(hoverPaused) {
  return Boolean(hoverPaused) ? TRAY_TOOLTIP_PAUSED : TRAY_TOOLTIP_ACTIVE;
}

/**
 * Builds the System Tray context menu template.
 */
function buildTrayMenuTemplate({
  dockVisible,
  hoverPaused,
  bridgeClientCount = 0,
  appName = APP_NAME,
  onToggleDock,
  onToggleHoverPaused,
  onOpenExtensionSetup = null,
  onQuit,
}) {
  if (typeof appName !== 'string' || appName.trim().length === 0) {
    throw new TypeError('appName must be a non-empty string');
  }

  if (typeof onToggleDock !== 'function') {
    throw new TypeError('onToggleDock must be a function');
  }

  if (typeof onToggleHoverPaused !== 'function') {
    throw new TypeError('onToggleHoverPaused must be a function');
  }

  if (typeof onQuit !== 'function') {
    throw new TypeError('onQuit must be a function');
  }

  const paused = Boolean(hoverPaused);
  const visible = Boolean(dockVisible);
  const bridgeConnected = Number(bridgeClientCount) > 0;

  const template = [
    {
      label: `${appName} — ${paused ? 'Auto-Reveal Paused' : 'Running'}`,
      enabled: false,
    },
    {
      label: bridgeConnected ? 'Chrome Bridge: Connected' : 'Chrome Bridge: Waiting',
      enabled: false,
    },
    { type: 'separator' },
    {
      label: visible ? 'Hide Dock' : 'Show Dock',
      click: onToggleDock,
    },
    {
      label: 'Pause Auto-Reveal',
      type: 'checkbox',
      checked: paused,
      click: onToggleHoverPaused,
    },
  ];

  if (typeof onOpenExtensionSetup === 'function') {
    template.push({
      label: 'Setup Chrome Extension...',
      click: onOpenExtensionSetup,
    });
  }

  template.push(
    { type: 'separator' },
    {
      label: `Quit ${appName}`,
      click: onQuit,
    }
  );

  return template;
}

/**
 * Returns false while auto-reveal is paused or the dock is pinned open manually from the tray.
 */
function shouldAcceptHoverStep({ hoverPaused, manualOpen }) {
  return !hoverPaused && !manualOpen;
}

module.exports = Object.freeze({
  buildDockWindowOptions,
  getTrayTooltip,
  buildTrayMenuTemplate,
  shouldAcceptHoverStep,
});
