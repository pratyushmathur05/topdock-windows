'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  TRAY_TOOLTIP_ACTIVE,
  TRAY_TOOLTIP_PAUSED,
} = require('../src/shared/constants');
const {
  buildDockWindowOptions,
  getTrayTooltip,
  buildTrayMenuTemplate,
  shouldAcceptHoverStep,
} = require('../src/shared/overlayConfig');

test('buildDockWindowOptions enforces overlay, non-focus-stealing, and security flags', () => {
  const bounds = { x: 530, y: 0, width: 860, height: 80 };
  const preloadPath = 'C:\\TopDock\\src\\preload\\index.js';
  const options = buildDockWindowOptions(bounds, preloadPath);

  assert.deepEqual(options, {
    x: 530,
    y: 0,
    width: 860,
    height: 80,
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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: preloadPath,
    },
  });

  assert.equal(Object.isFrozen(options), true);
  assert.equal(Object.isFrozen(options.webPreferences), true);
  assert.throws(() => {
    'use strict';
    options.focusable = true;
  }, TypeError);
  assert.throws(() => {
    'use strict';
    options.webPreferences.sandbox = false;
  }, TypeError);
});

test('buildDockWindowOptions validates dockBounds and preloadPath', () => {
  const preloadPath = 'C:\\TopDock\\src\\preload\\index.js';

  for (const badBounds of [
    null,
    undefined,
    'bad',
    { x: NaN, y: 0, width: 860, height: 80 },
    { x: 0, y: Infinity, width: 860, height: 80 },
  ]) {
    assert.throws(() => buildDockWindowOptions(badBounds, preloadPath), TypeError);
  }

  for (const badBounds of [
    { x: 0, y: 0, width: 0, height: 80 },
    { x: 0, y: 0, width: -10, height: 80 },
    { x: 0, y: 0, width: 860, height: 0 },
    { x: 0, y: 0, width: 860, height: -5 },
    { x: 0, y: 0, width: NaN, height: 80 },
  ]) {
    assert.throws(() => buildDockWindowOptions(badBounds, preloadPath), RangeError);
  }

  const validBounds = { x: 0, y: 0, width: 860, height: 80 };
  for (const badPreload of ['', '   ', null, undefined, 123]) {
    assert.throws(() => buildDockWindowOptions(validBounds, badPreload), TypeError);
  }
});

test('getTrayTooltip reflects paused and active states', () => {
  assert.equal(getTrayTooltip(false), TRAY_TOOLTIP_ACTIVE);
  assert.equal(getTrayTooltip(0), TRAY_TOOLTIP_ACTIVE);
  assert.equal(getTrayTooltip(true), TRAY_TOOLTIP_PAUSED);
  assert.equal(getTrayTooltip(1), TRAY_TOOLTIP_PAUSED);
});

test('buildTrayMenuTemplate flips labels, checkbox, and invokes callbacks', () => {
  const calls = [];
  const onToggleDock = () => calls.push('toggleDock');
  const onToggleHoverPaused = () => calls.push('togglePause');
  const onQuit = () => calls.push('quit');

  const activeTemplate = buildTrayMenuTemplate({
    dockVisible: false,
    hoverPaused: false,
    onToggleDock,
    onToggleHoverPaused,
    onQuit,
  });

  assert.equal(activeTemplate.length, 7);
  assert.deepEqual(activeTemplate[0], { label: 'TopDock — Running', enabled: false });
  assert.deepEqual(activeTemplate[1], { label: 'Chrome Bridge: Waiting', enabled: false });
  assert.deepEqual(activeTemplate[2], { type: 'separator' });
  assert.equal(activeTemplate[3].label, 'Show Dock');
  assert.equal(activeTemplate[4].label, 'Pause Auto-Reveal');
  assert.equal(activeTemplate[4].type, 'checkbox');
  assert.equal(activeTemplate[4].checked, false);
  assert.deepEqual(activeTemplate[5], { type: 'separator' });
  assert.equal(activeTemplate[6].label, 'Quit TopDock');

  activeTemplate[3].click();
  activeTemplate[4].click();
  activeTemplate[6].click();
  assert.deepEqual(calls, ['toggleDock', 'togglePause', 'quit']);

  const pausedVisibleTemplate = buildTrayMenuTemplate({
    dockVisible: true,
    hoverPaused: true,
    bridgeClientCount: 1,
    appName: 'MyDock',
    onToggleDock,
    onToggleHoverPaused,
    onOpenExtensionSetup: () => calls.push('setupExtension'),
    onQuit,
  });

  assert.equal(pausedVisibleTemplate.length, 8);
  assert.deepEqual(pausedVisibleTemplate[0], {
    label: 'MyDock — Auto-Reveal Paused',
    enabled: false,
  });
  assert.deepEqual(pausedVisibleTemplate[1], {
    label: 'Chrome Bridge: Connected',
    enabled: false,
  });
  assert.equal(pausedVisibleTemplate[3].label, 'Hide Dock');
  assert.equal(pausedVisibleTemplate[4].checked, true);
  assert.equal(pausedVisibleTemplate[5].label, 'Setup Chrome Extension...');
  pausedVisibleTemplate[5].click();
  assert.equal(calls[calls.length - 1], 'setupExtension');
  assert.equal(pausedVisibleTemplate[7].label, 'Quit MyDock');
});

test('buildTrayMenuTemplate throws TypeError for invalid appName or callbacks', () => {
  const noop = () => {};

  for (const badName of ['', '   ', null, 42]) {
    assert.throws(
      () =>
        buildTrayMenuTemplate({
          dockVisible: false,
          hoverPaused: false,
          appName: badName,
          onToggleDock: noop,
          onToggleHoverPaused: noop,
          onQuit: noop,
        }),
      TypeError
    );
  }

  assert.throws(
    () =>
      buildTrayMenuTemplate({
        dockVisible: false,
        hoverPaused: false,
        onToggleDock: null,
        onToggleHoverPaused: noop,
        onQuit: noop,
      }),
    TypeError
  );

  assert.throws(
    () =>
      buildTrayMenuTemplate({
        dockVisible: false,
        hoverPaused: false,
        onToggleDock: noop,
        onToggleHoverPaused: 'nope',
        onQuit: noop,
      }),
    TypeError
  );

  assert.throws(
    () =>
      buildTrayMenuTemplate({
        dockVisible: false,
        hoverPaused: false,
        onToggleDock: noop,
        onToggleHoverPaused: noop,
        onQuit: undefined,
      }),
    TypeError
  );
});

test('shouldAcceptHoverStep covers all four boolean combinations', () => {
  assert.equal(shouldAcceptHoverStep({ hoverPaused: false, manualOpen: false }), true);
  assert.equal(shouldAcceptHoverStep({ hoverPaused: true, manualOpen: false }), false);
  assert.equal(shouldAcceptHoverStep({ hoverPaused: false, manualOpen: true }), false);
  assert.equal(shouldAcceptHoverStep({ hoverPaused: true, manualOpen: true }), false);
});
