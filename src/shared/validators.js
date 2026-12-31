'use strict';

const { PROTOCOL_VERSION, SPOTIFY_WEB_ORIGIN, WS_HOST, WS_PORT } = require('./constants');

const MIN_PORT = 1;
const MAX_PORT = 65535;

/**
 * Returns true only for the exact loopback IPv4 host '127.0.0.1'.
 */
function isLocalWebSocketHost(host) {
  return typeof host === 'string' && host === WS_HOST;
}

/**
 * Returns true only for HTTPS URLs whose origin is exactly 'https://open.spotify.com'.
 */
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

/**
 * Validates and returns a frozen WebSocket bridge configuration object.
 * Guarantees host is loopback '127.0.0.1' and port is an integer in 1..65535.
 */
function createBridgeConfig(overrides = {}) {
  const host = overrides.host === undefined ? WS_HOST : overrides.host;
  const port = overrides.port === undefined ? WS_PORT : overrides.port;

  if (!isLocalWebSocketHost(host)) {
    throw new TypeError(`Bridge host must be '${WS_HOST}', received: ${String(host)}`);
  }

  if (!Number.isInteger(port) || port < MIN_PORT || port > MAX_PORT) {
    throw new RangeError(
      `Bridge port must be an integer between ${MIN_PORT} and ${MAX_PORT}, received: ${String(port)}`
    );
  }

  return Object.freeze({
    host,
    port,
    url: `ws://${host}:${port}`,
    protocolVersion: PROTOCOL_VERSION,
  });
}

module.exports = Object.freeze({
  isLocalWebSocketHost,
  isSpotifyWebUrl,
  createBridgeConfig,
});
