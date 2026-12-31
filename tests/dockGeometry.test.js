'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  computeDockBounds,
  isPointInTopTrigger,
  isPointInDockZone,
} = require('../src/shared/dockGeometry');

test('computeDockBounds centers dock on standard 1920x1080 display and freezes output', () => {
  const bounds = computeDockBounds({ x: 0, y: 0, width: 1920, height: 1080 });
  assert.deepEqual(bounds, {
    x: 530,
    y: 0,
    width: 860,
    height: 80,
  });
  assert.equal(Object.isFrozen(bounds), true);
  assert.throws(() => {
    'use strict';
    bounds.width = 500;
  }, TypeError);
});

test('computeDockBounds clamps width on narrow 640x480 display and respects origin offsets', () => {
  assert.deepEqual(computeDockBounds({ x: 0, y: 0, width: 640, height: 480 }), {
    x: 16,
    y: 0,
    width: 608,
    height: 80,
  });

  // Extremely narrow display still yields width >= 1
  assert.deepEqual(computeDockBounds({ x: 0, y: 0, width: 10, height: 100 }), {
    x: 5,
    y: 0,
    width: 1,
    height: 80,
  });

  assert.deepEqual(
    computeDockBounds({ x: 1920, y: 100, width: 1280, height: 720 }),
    {
      x: 2130,
      y: 100,
      width: 860,
      height: 80,
    }
  );
});

test('computeDockBounds supports valid custom options', () => {
  const bounds = computeDockBounds(
    { x: 0, y: 0, width: 1000, height: 800 },
    { maxWidth: 600, sideMargin: 0, height: 96 }
  );
  assert.deepEqual(bounds, {
    x: 200,
    y: 0,
    width: 600,
    height: 96,
  });
});

test('computeDockBounds rejects invalid displayBounds and options', () => {
  for (const invalid of [null, undefined, 'bad', { x: NaN, y: 0, width: 100, height: 100 }, { x: 0, y: Infinity, width: 100, height: 100 }]) {
    assert.throws(() => computeDockBounds(invalid), TypeError);
  }

  for (const invalid of [
    { x: 0, y: 0, width: 0, height: 100 },
    { x: 0, y: 0, width: -10, height: 100 },
    { x: 0, y: 0, width: 100, height: 0 },
    { x: 0, y: 0, width: 100, height: -5 },
    { x: 0, y: 0, width: NaN, height: 100 },
    { x: 0, y: 0, width: 100, height: Infinity },
  ]) {
    assert.throws(() => computeDockBounds(invalid), RangeError);
  }

  const display = { x: 0, y: 0, width: 1920, height: 1080 };
  assert.throws(() => computeDockBounds(display, { maxWidth: NaN }), RangeError);
  assert.throws(() => computeDockBounds(display, { maxWidth: 0 }), RangeError);
  assert.throws(() => computeDockBounds(display, { height: 0 }), RangeError);
  assert.throws(() => computeDockBounds(display, { height: -1 }), RangeError);
  assert.throws(() => computeDockBounds(display, { sideMargin: -1 }), RangeError);
  assert.throws(() => computeDockBounds(display, { sideMargin: Infinity }), RangeError);
});

test('isPointInTopTrigger validates boundaries, custom height, and invalid inputs', () => {
  const display = { x: 100, y: 50, width: 1000, height: 600 };

  assert.equal(isPointInTopTrigger({ x: 100, y: 50 }, display), true);
  assert.equal(isPointInTopTrigger({ x: 500, y: 53 }, display), true);
  assert.equal(isPointInTopTrigger({ x: 1099, y: 53 }, display), true);

  // Exact exclusive outer boundaries
  assert.equal(isPointInTopTrigger({ x: 1100, y: 50 }, display), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 54 }, display), false);

  // Outside display
  assert.equal(isPointInTopTrigger({ x: 99, y: 50 }, display), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 49 }, display), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 200 }, display), false);

  // Custom trigger height
  assert.equal(isPointInTopTrigger({ x: 500, y: 59 }, display, 10), true);
  assert.equal(isPointInTopTrigger({ x: 500, y: 60 }, display, 10), false);

  // Invalid inputs
  assert.equal(isPointInTopTrigger({ x: 500, y: 50 }, display, 0), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 50 }, display, -4), false);
  assert.equal(isPointInTopTrigger(null, display), false);
  assert.equal(isPointInTopTrigger({ x: '500', y: 50 }, display), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: NaN }, display), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 50 }, null), false);
  assert.equal(isPointInTopTrigger({ x: 500, y: 50 }, { x: 0, y: 0, width: 0, height: 100 }), false);
});

test('isPointInDockZone validates pill, margin, exact boundaries, and invalid inputs', () => {
  const dock = { x: 500, y: 0, width: 860, height: 80 };

  // Inside pill
  assert.equal(isPointInDockZone({ x: 900, y: 40 }, dock), true);

  // Inside default 12px margin
  assert.equal(isPointInDockZone({ x: 488, y: -12 }, dock), true);
  assert.equal(isPointInDockZone({ x: 1371, y: 91 }, dock), true);

  // Exact exclusive outer boundaries
  assert.equal(isPointInDockZone({ x: 487, y: 40 }, dock), false);
  assert.equal(isPointInDockZone({ x: 1372, y: 40 }, dock), false);
  assert.equal(isPointInDockZone({ x: 900, y: -13 }, dock), false);
  assert.equal(isPointInDockZone({ x: 900, y: 92 }, dock), false);

  // Zero margin
  assert.equal(isPointInDockZone({ x: 500, y: 0 }, dock, 0), true);
  assert.equal(isPointInDockZone({ x: 499, y: 0 }, dock, 0), false);

  // Invalid inputs
  assert.equal(isPointInDockZone({ x: 900, y: 40 }, dock, -1), false);
  assert.equal(isPointInDockZone({ x: 900, y: 40 }, dock, NaN), false);
  assert.equal(isPointInDockZone(null, dock), false);
  assert.equal(isPointInDockZone({ x: 900, y: 40 }, { x: 0, y: 0, width: 100, height: -10 }), false);
});
