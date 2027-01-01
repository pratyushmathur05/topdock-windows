'use strict';

const {
  DEFAULT_HOVER_TRIGGER_DELAY_MS,
  DEFAULT_AUTO_HIDE_DELAY_MS,
  DEFAULT_TRIGGER_HEIGHT_PX,
  DEFAULT_DOCK_KEEPALIVE_MARGIN_PX,
} = require('./constants');
const { isPointInTopTrigger, isPointInDockZone } = require('./dockGeometry');

function resolveNonNegativeOption(value, fallback, name) {
  const resolved = value === undefined ? fallback : value;
  if (typeof resolved !== 'number' || !Number.isFinite(resolved) || resolved < 0) {
    throw new RangeError(
      `${name} must be a non-negative finite number, received: ${String(resolved)}`
    );
  }
  return resolved;
}

/**
 * Creates a deterministic, timer-free hover state machine for main-process cursor polling.
 * Polling avoids placing an invisible strip over maximized browser tabs or window controls.
 */
function createHoverStateMachine(options = {}) {
  const hoverTriggerDelayMs = resolveNonNegativeOption(
    options.hoverTriggerDelayMs,
    DEFAULT_HOVER_TRIGGER_DELAY_MS,
    'hoverTriggerDelayMs'
  );
  const autoHideDelayMs = resolveNonNegativeOption(
    options.autoHideDelayMs,
    DEFAULT_AUTO_HIDE_DELAY_MS,
    'autoHideDelayMs'
  );
  const triggerHeightPx = resolveNonNegativeOption(
    options.triggerHeightPx,
    DEFAULT_TRIGGER_HEIGHT_PX,
    'triggerHeightPx'
  );
  const keepAliveMarginPx = resolveNonNegativeOption(
    options.keepAliveMarginPx,
    DEFAULT_DOCK_KEEPALIVE_MARGIN_PX,
    'keepAliveMarginPx'
  );

  let state = 'hidden';
  let pendingSince = null;

  function isVisible() {
    return state === 'visible' || state === 'hide-pending';
  }

  function getState() {
    return state;
  }

  function reset() {
    const changed = state !== 'hidden';
    state = 'hidden';
    pendingSince = null;
    return Object.freeze({ state, visible: false, changed });
  }

  function reveal() {
    const changed = !isVisible();
    state = 'visible';
    pendingSince = null;
    return Object.freeze({ state, visible: true, changed });
  }

  function step({ cursor, displayBounds, dockBounds, nowMs }) {
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
      throw new TypeError(`nowMs must be a finite number, received: ${String(nowMs)}`);
    }

    const previousState = state;
    const inTopTrigger = isPointInTopTrigger(cursor, displayBounds, triggerHeightPx);
    const inDockZone = isPointInDockZone(cursor, dockBounds, keepAliveMarginPx);

    if (state === 'hidden') {
      if (inTopTrigger) {
        if (hoverTriggerDelayMs === 0) {
          state = 'visible';
          pendingSince = null;
        } else {
          state = 'hover-pending';
          pendingSince = nowMs;
        }
      }
    } else if (state === 'hover-pending') {
      if (!inTopTrigger) {
        state = 'hidden';
        pendingSince = null;
      } else if (nowMs - pendingSince >= hoverTriggerDelayMs) {
        state = 'visible';
        pendingSince = null;
      }
    } else if (state === 'visible') {
      if (!inDockZone && !inTopTrigger) {
        if (autoHideDelayMs === 0) {
          state = 'hidden';
          pendingSince = null;
        } else {
          state = 'hide-pending';
          pendingSince = nowMs;
        }
      }
    } else if (inDockZone || inTopTrigger) {
      state = 'visible';
      pendingSince = null;
    } else if (nowMs - pendingSince >= autoHideDelayMs) {
      state = 'hidden';
      pendingSince = null;
    }

    return Object.freeze({
      state,
      visible: isVisible(),
      changed: state !== previousState,
    });
  }

  return Object.freeze({
    getState,
    isVisible,
    reset,
    reveal,
    step,
  });
}

module.exports = Object.freeze({
  createHoverStateMachine,
});
