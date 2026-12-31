'use strict';

const {
  DOCK_DEFAULT_WIDTH,
  DOCK_DEFAULT_HEIGHT,
  DOCK_SIDE_MARGIN,
  DEFAULT_TRIGGER_HEIGHT_PX,
  DEFAULT_DOCK_KEEPALIVE_MARGIN_PX,
} = require('./constants');

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isValidPoint(point) {
  return (
    Boolean(point) &&
    typeof point === 'object' &&
    isFiniteNumber(point.x) &&
    isFiniteNumber(point.y)
  );
}

function isValidBounds(bounds) {
  return (
    Boolean(bounds) &&
    typeof bounds === 'object' &&
    isFiniteNumber(bounds.x) &&
    isFiniteNumber(bounds.y) &&
    isFiniteNumber(bounds.width) &&
    isFiniteNumber(bounds.height) &&
    bounds.width > 0 &&
    bounds.height > 0
  );
}

/**
 * Computes horizontally centered dock window bounds anchored to displayBounds.y.
 * The transparent window spans from displayBounds.y down by `height`, and the
 * renderer adds CSS top padding equal to DOCK_TOP_OFFSET so the visible pill
 * floats below the top edge while the gap remains inside the hover zone.
 */
function computeDockBounds(displayBounds, options = {}) {
  if (
    !displayBounds ||
    typeof displayBounds !== 'object' ||
    !isFiniteNumber(displayBounds.x) ||
    !isFiniteNumber(displayBounds.y)
  ) {
    throw new TypeError('displayBounds must have finite numeric x and y coordinates');
  }

  if (
    !isFiniteNumber(displayBounds.width) ||
    !isFiniteNumber(displayBounds.height) ||
    displayBounds.width <= 0 ||
    displayBounds.height <= 0
  ) {
    throw new RangeError('displayBounds width and height must be positive finite numbers');
  }

  const maxWidth = options.maxWidth === undefined ? DOCK_DEFAULT_WIDTH : options.maxWidth;
  const sideMargin = options.sideMargin === undefined ? DOCK_SIDE_MARGIN : options.sideMargin;
  const height = options.height === undefined ? DOCK_DEFAULT_HEIGHT : options.height;

  if (!isFiniteNumber(maxWidth) || maxWidth <= 0) {
    throw new RangeError(`maxWidth must be a positive finite number, received: ${String(maxWidth)}`);
  }

  if (!isFiniteNumber(height) || height <= 0) {
    throw new RangeError(`height must be a positive finite number, received: ${String(height)}`);
  }

  if (!isFiniteNumber(sideMargin) || sideMargin < 0) {
    throw new RangeError(
      `sideMargin must be a non-negative finite number, received: ${String(sideMargin)}`
    );
  }

  const width = Math.min(maxWidth, Math.max(1, displayBounds.width - sideMargin * 2));
  const x = Math.round(displayBounds.x + (displayBounds.width - width) / 2);
  const y = displayBounds.y;

  return Object.freeze({ x, y, width, height });
}

/**
 * Returns true only when `point` lies within the top-edge trigger strip of `displayBounds`.
 */
function isPointInTopTrigger(
  point,
  displayBounds,
  triggerHeightPx = DEFAULT_TRIGGER_HEIGHT_PX
) {
  if (
    !isValidPoint(point) ||
    !isValidBounds(displayBounds) ||
    !isFiniteNumber(triggerHeightPx) ||
    triggerHeightPx <= 0
  ) {
    return false;
  }

  return (
    point.x >= displayBounds.x &&
    point.x < displayBounds.x + displayBounds.width &&
    point.y >= displayBounds.y &&
    point.y < displayBounds.y + triggerHeightPx
  );
}

/**
 * Returns true when `point` lies inside `dockBounds` expanded by `marginPx` on all sides.
 */
function isPointInDockZone(
  point,
  dockBounds,
  marginPx = DEFAULT_DOCK_KEEPALIVE_MARGIN_PX
) {
  if (
    !isValidPoint(point) ||
    !isValidBounds(dockBounds) ||
    !isFiniteNumber(marginPx) ||
    marginPx < 0
  ) {
    return false;
  }

  return (
    point.x >= dockBounds.x - marginPx &&
    point.x < dockBounds.x + dockBounds.width + marginPx &&
    point.y >= dockBounds.y - marginPx &&
    point.y < dockBounds.y + dockBounds.height + marginPx
  );
}

module.exports = Object.freeze({
  computeDockBounds,
  isPointInTopTrigger,
  isPointInDockZone,
});
