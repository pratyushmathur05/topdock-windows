'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  PROTOCOL_VERSION,
  WS_MAX_PAYLOAD_BYTES,
  MESSAGE_TYPES,
} = require('../src/shared/constants');
const {
  isAllowedBridgeOrigin,
  encodeMessage,
  parseMessage,
  computeReconnectDelayMs,
} = require('../src/shared/bridgeProtocol');

test('isAllowedBridgeOrigin allows only absent/empty and valid 32-char extension origins', () => {
  assert.equal(isAllowedBridgeOrigin(undefined), true);
  assert.equal(isAllowedBridgeOrigin(''), true);
  assert.equal(isAllowedBridgeOrigin('chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), true);
  assert.equal(isAllowedBridgeOrigin('chrome-extension://abcdefghijklmnopabcdefghijklmnop'), true);

  const rejected = [
    'chrome-extension://AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', // 31 chars
    'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', // 33 chars
    'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/',
    'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/path',
    'chrome-extension://zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz',
    'http://localhost',
    'http://127.0.0.1:38912',
    'https://open.spotify.com',
    'null',
    'file://',
    'ws://127.0.0.1:38912',
    null,
    123,
    {},
  ];

  for (const origin of rejected) {
    assert.equal(
      isAllowedBridgeOrigin(origin),
      false,
      `Expected origin ${String(origin)} to be rejected`
    );
  }
});

test('encodeMessage produces versioned JSON and validates type/payload', () => {
  assert.equal(
    encodeMessage(MESSAGE_TYPES.HELLO),
    JSON.stringify({ v: PROTOCOL_VERSION, type: 'hello', payload: {} })
  );
  assert.equal(
    encodeMessage(MESSAGE_TYPES.PING, { seq: 1 }),
    JSON.stringify({ v: PROTOCOL_VERSION, type: 'ping', payload: { seq: 1 } })
  );

  assert.throws(() => encodeMessage('not_a_type'), TypeError);
  assert.throws(() => encodeMessage(123), TypeError);
  assert.throws(() => encodeMessage(MESSAGE_TYPES.HELLO, null), TypeError);
  assert.throws(() => encodeMessage(MESSAGE_TYPES.HELLO, []), TypeError);
  assert.throws(() => encodeMessage(MESSAGE_TYPES.HELLO, 'text'), TypeError);
});

test('parseMessage accepts valid string and Buffer and safely rejects bad wire input', () => {
  const validJson = encodeMessage(MESSAGE_TYPES.HELLO, { client: 'chrome-extension' });
  const fromString = parseMessage(validJson);
  assert.equal(fromString.ok, true);
  assert.deepEqual(fromString.message, {
    v: PROTOCOL_VERSION,
    type: 'hello',
    payload: { client: 'chrome-extension' },
  });
  assert.equal(Object.isFrozen(fromString), true);
  assert.equal(Object.isFrozen(fromString.message), true);

  const fromBuffer = parseMessage(Buffer.from(validJson, 'utf8'));
  assert.equal(fromBuffer.ok, true);
  assert.deepEqual(fromBuffer.message, fromString.message);

  // Invalid input type
  assert.deepEqual(parseMessage(null), { ok: false, error: 'invalid_input' });
  assert.deepEqual(parseMessage(123), { ok: false, error: 'invalid_input' });
  assert.deepEqual(parseMessage({}), { ok: false, error: 'invalid_input' });

  // Oversized payload (> 64 KiB)
  const oversized = 'a'.repeat(WS_MAX_PAYLOAD_BYTES + 1);
  assert.deepEqual(parseMessage(oversized), { ok: false, error: 'payload_too_large' });
  assert.deepEqual(parseMessage(Buffer.alloc(WS_MAX_PAYLOAD_BYTES + 1, 0x61)), {
    ok: false,
    error: 'payload_too_large',
  });

  // Malformed JSON
  assert.deepEqual(parseMessage('{not json'), { ok: false, error: 'invalid_json' });

  // Invalid envelope (non-plain object JSON)
  assert.deepEqual(parseMessage('[]'), { ok: false, error: 'invalid_envelope' });
  assert.deepEqual(parseMessage('null'), { ok: false, error: 'invalid_envelope' });
  assert.deepEqual(parseMessage('"hi"'), { ok: false, error: 'invalid_envelope' });

  // Wrong version
  assert.deepEqual(
    parseMessage(JSON.stringify({ v: 2, type: 'hello', payload: {} })),
    { ok: false, error: 'unsupported_version' }
  );

  // Unknown type
  assert.deepEqual(
    parseMessage(JSON.stringify({ v: PROTOCOL_VERSION, type: 'evil:cmd', payload: {} })),
    { ok: false, error: 'unknown_type' }
  );

  // Invalid payload
  assert.deepEqual(
    parseMessage(JSON.stringify({ v: PROTOCOL_VERSION, type: 'hello', payload: [] })),
    { ok: false, error: 'invalid_payload' }
  );
  assert.deepEqual(
    parseMessage(JSON.stringify({ v: PROTOCOL_VERSION, type: 'hello', payload: null })),
    { ok: false, error: 'invalid_payload' }
  );
});

test('computeReconnectDelayMs applies capped deterministic exponential backoff', () => {
  assert.equal(computeReconnectDelayMs(0), 1000);
  assert.equal(computeReconnectDelayMs(1), 2000);
  assert.equal(computeReconnectDelayMs(2), 4000);
  assert.equal(computeReconnectDelayMs(3), 8000);
  assert.equal(computeReconnectDelayMs(4), 15000);
  assert.equal(computeReconnectDelayMs(10), 15000);
  assert.equal(computeReconnectDelayMs(1000), 15000);

  assert.equal(computeReconnectDelayMs(0, 500, 3000), 500);
  assert.equal(computeReconnectDelayMs(3, 500, 3000), 3000);

  assert.throws(() => computeReconnectDelayMs(-1), RangeError);
  assert.throws(() => computeReconnectDelayMs(1.5), RangeError);
  assert.throws(() => computeReconnectDelayMs(NaN), RangeError);
  assert.throws(() => computeReconnectDelayMs('0'), RangeError);
  assert.throws(() => computeReconnectDelayMs(0, 0, 1000), RangeError);
  assert.throws(() => computeReconnectDelayMs(0, -100, 1000), RangeError);
  assert.throws(() => computeReconnectDelayMs(0, 2000, 1000), RangeError);
  assert.throws(() => computeReconnectDelayMs(0, 1000, Infinity), RangeError);
});
