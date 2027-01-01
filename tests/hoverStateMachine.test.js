'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { createHoverStateMachine } = require('../src/shared/hoverStateMachine');

const displayBounds = { x: 0, y: 0, width: 1920, height: 1080 };
const dockBounds = { x: 530, y: 0, width: 860, height: 80 };

const inTrigger = { x: 900, y: 1 };
const inTriggerFarLeft = { x: 10, y: 1 };
const inDock = { x: 900, y: 50 };
const outside = { x: 900, y: 400 };

test('hoverStateMachine runs full lifecycle and freezes step results', () => {
  const machine = createHoverStateMachine();
  assert.equal(machine.getState(), 'hidden');
  assert.equal(machine.isVisible(), false);

  // Staying outside stays hidden
  const idle = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 0 });
  assert.deepEqual(idle, { state: 'hidden', visible: false, changed: false });
  assert.equal(Object.isFrozen(idle), true);

  // Enter top trigger -> hover-pending
  const pending = machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 100 });
  assert.deepEqual(pending, { state: 'hover-pending', visible: false, changed: true });
  assert.equal(machine.isVisible(), false);

  // Before delay expires -> still hover-pending
  const stillPending = machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 249 });
  assert.deepEqual(stillPending, { state: 'hover-pending', visible: false, changed: false });

  // At delay threshold (150ms) -> visible
  const shown = machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 250 });
  assert.deepEqual(shown, { state: 'visible', visible: true, changed: true });
  assert.equal(machine.getState(), 'visible');
  assert.equal(machine.isVisible(), true);

  // Staying in dock stays visible
  const stayInDock = machine.step({ cursor: inDock, displayBounds, dockBounds, nowMs: 500 });
  assert.deepEqual(stayInDock, { state: 'visible', visible: true, changed: false });

  // Leaving dock -> hide-pending (still visible during grace period)
  const hidePending = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 600 });
  assert.deepEqual(hidePending, { state: 'hide-pending', visible: true, changed: true });
  assert.equal(machine.isVisible(), true);

  // Before auto-hide delay expires -> still hide-pending
  const stillHiding = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 1049 });
  assert.deepEqual(stillHiding, { state: 'hide-pending', visible: true, changed: false });

  // At auto-hide threshold (450ms) -> hidden
  const hidden = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 1050 });
  assert.deepEqual(hidden, { state: 'hidden', visible: false, changed: true });
  assert.equal(machine.isVisible(), false);
});

test('brief accidental top-edge flick cancels hover-pending back to hidden', () => {
  const machine = createHoverStateMachine();
  assert.equal(
    machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 0 }).state,
    'hover-pending'
  );
  const cancelled = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 50 });
  assert.deepEqual(cancelled, { state: 'hidden', visible: false, changed: true });
});

test('returning to dock or top trigger cancels hide-pending back to visible', () => {
  const machine = createHoverStateMachine();
  machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 0 });
  machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 200 });

  // Leave briefly -> hide-pending, re-enter dock
  machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 300 });
  const backInDock = machine.step({ cursor: inDock, displayBounds, dockBounds, nowMs: 400 });
  assert.deepEqual(backInDock, { state: 'visible', visible: true, changed: true });

  // Move to top trigger outside dock horizontal span -> still stays visible
  const onTopEdge = machine.step({ cursor: inTriggerFarLeft, displayBounds, dockBounds, nowMs: 450 });
  assert.deepEqual(onTopEdge, { state: 'visible', visible: true, changed: false });

  // Leave then return to top trigger during hide-pending
  machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 500 });
  const backInTrigger = machine.step({ cursor: inTriggerFarLeft, displayBounds, dockBounds, nowMs: 600 });
  assert.deepEqual(backInTrigger, { state: 'visible', visible: true, changed: true });
});

test('zero-delay options transition immediately', () => {
  const machine = createHoverStateMachine({
    hoverTriggerDelayMs: 0,
    autoHideDelayMs: 0,
  });

  const shown = machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 0 });
  assert.deepEqual(shown, { state: 'visible', visible: true, changed: true });

  const hidden = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 1 });
  assert.deepEqual(hidden, { state: 'hidden', visible: false, changed: true });
});

test('reset clears active state and reports changed accurately', () => {
  const machine = createHoverStateMachine();
  assert.deepEqual(machine.reset(), { state: 'hidden', visible: false, changed: false });

  machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: 0 });
  assert.deepEqual(machine.reset(), { state: 'hidden', visible: false, changed: true });
  assert.equal(machine.getState(), 'hidden');
  assert.equal(machine.isVisible(), false);
});

test('reveal forces visible state cleanly and allows subsequent auto-hide', () => {
  const machine = createHoverStateMachine({ autoHideDelayMs: 400 });
  const revealed = machine.reveal();
  assert.deepEqual(revealed, { state: 'visible', visible: true, changed: true });
  assert.equal(Object.isFrozen(revealed), true);
  assert.equal(machine.isVisible(), true);

  // Calling reveal again while visible reports changed: false
  assert.deepEqual(machine.reveal(), { state: 'visible', visible: true, changed: false });

  // Moving cursor outside after reveal triggers hide-pending then hidden
  const pending = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 100 });
  assert.deepEqual(pending, { state: 'hide-pending', visible: true, changed: true });
  const hidden = machine.step({ cursor: outside, displayBounds, dockBounds, nowMs: 500 });
  assert.deepEqual(hidden, { state: 'hidden', visible: false, changed: true });
});

test('invalid constructor options throw RangeError and invalid nowMs throws TypeError', () => {
  assert.throws(() => createHoverStateMachine({ hoverTriggerDelayMs: -1 }), RangeError);
  assert.throws(() => createHoverStateMachine({ autoHideDelayMs: Infinity }), RangeError);
  assert.throws(() => createHoverStateMachine({ triggerHeightPx: '4' }), RangeError);
  assert.throws(() => createHoverStateMachine({ keepAliveMarginPx: NaN }), RangeError);

  const machine = createHoverStateMachine();
  assert.throws(
    () => machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: NaN }),
    TypeError
  );
  assert.throws(
    () => machine.step({ cursor: inTrigger, displayBounds, dockBounds, nowMs: '100' }),
    TypeError
  );
});
