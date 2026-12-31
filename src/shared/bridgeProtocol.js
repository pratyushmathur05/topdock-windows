'use strict';

const {
  PROTOCOL_VERSION,
  WS_MAX_PAYLOAD_BYTES,
  WS_RECONNECT_BASE_MS,
  WS_RECONNECT_MAX_MS,
  MESSAGE_TYPES,
} = require('./constants');

const ALLOWED_MESSAGE_TYPES = new Set(Object.values(MESSAGE_TYPES));
const CHROME_EXTENSION_ORIGIN_RE = /^chrome-extension:\/\/[a-p]{32}$/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * CSWSH guard: allows only absent/empty origins (local non-browser clients)
 * and valid 32-character Chrome extension origins.
 */
function isAllowedBridgeOrigin(origin) {
  if (origin === undefined || origin === '') {
    return true;
  }

  if (typeof origin !== 'string') {
    return false;
  }

  return CHROME_EXTENSION_ORIGIN_RE.test(origin);
}

/**
 * Encodes a versioned JSON bridge message envelope.
 */
function encodeMessage(type, payload = {}) {
  if (!ALLOWED_MESSAGE_TYPES.has(type)) {
    throw new TypeError(`Unknown bridge message type: ${String(type)}`);
  }

  if (!isPlainObject(payload)) {
    throw new TypeError('Bridge message payload must be a plain object');
  }

  return JSON.stringify({
    v: PROTOCOL_VERSION,
    type,
    payload,
  });
}

/**
 * Safely parses and validates an incoming wire message without throwing.
 */
function parseMessage(raw) {
  const isString = typeof raw === 'string';
  if (!isString && !Buffer.isBuffer(raw)) {
    return Object.freeze({ ok: false, error: 'invalid_input' });
  }

  const byteLength = isString ? Buffer.byteLength(raw, 'utf8') : raw.length;
  if (byteLength > WS_MAX_PAYLOAD_BYTES) {
    return Object.freeze({ ok: false, error: 'payload_too_large' });
  }

  const text = isString ? raw : raw.toString('utf8');
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return Object.freeze({ ok: false, error: 'invalid_json' });
  }

  if (!isPlainObject(parsed)) {
    return Object.freeze({ ok: false, error: 'invalid_envelope' });
  }

  if (parsed.v !== PROTOCOL_VERSION) {
    return Object.freeze({ ok: false, error: 'unsupported_version' });
  }

  if (!ALLOWED_MESSAGE_TYPES.has(parsed.type)) {
    return Object.freeze({ ok: false, error: 'unknown_type' });
  }

  if (!isPlainObject(parsed.payload)) {
    return Object.freeze({ ok: false, error: 'invalid_payload' });
  }

  return Object.freeze({
    ok: true,
    message: Object.freeze({
      v: parsed.v,
      type: parsed.type,
      payload: parsed.payload,
    }),
  });
}

/**
 * Deterministic exponential backoff delay capped at maxMs.
 */
function computeReconnectDelayMs(
  attempt,
  baseMs = WS_RECONNECT_BASE_MS,
  maxMs = WS_RECONNECT_MAX_MS
) {
  if (typeof attempt !== 'number' || !Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError(`attempt must be a non-negative integer, received: ${String(attempt)}`);
  }

  if (typeof baseMs !== 'number' || !Number.isFinite(baseMs) || baseMs <= 0) {
    throw new RangeError(`baseMs must be a positive finite number, received: ${String(baseMs)}`);
  }

  if (typeof maxMs !== 'number' || !Number.isFinite(maxMs) || maxMs < baseMs) {
    throw new RangeError(
      `maxMs must be a finite number >= baseMs (${baseMs}), received: ${String(maxMs)}`
    );
  }

  return Math.min(maxMs, baseMs * 2 ** attempt);
}

module.exports = Object.freeze({
  isAllowedBridgeOrigin,
  encodeMessage,
  parseMessage,
  computeReconnectDelayMs,
});
