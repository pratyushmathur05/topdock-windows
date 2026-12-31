'use strict';

const {
  SPOTIFY_WEB_ORIGIN,
  MEDIA_SOURCE_SPOTIFY_WEB,
  MEDIA_COMMANDS,
  MAX_MEDIA_TITLE_LENGTH,
  MAX_MEDIA_ARTIST_LENGTH,
} = require('./constants');
const { isSpotifyWebUrl } = require('./validators');

const ALLOWED_MEDIA_COMMANDS = new Set(Object.values(MEDIA_COMMANDS));

const EMPTY_MEDIA_STATE = Object.freeze({
  active: false,
  isPlaying: false,
  title: '',
  artist: '',
  source: MEDIA_SOURCE_SPOTIFY_WEB,
  origin: SPOTIFY_WEB_ORIGIN,
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPositiveSafeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Validates and normalizes an untrusted media:update payload without throwing.
 * Strictly allows only Spotify Web (source === 'spotify-web' and origin === 'https://open.spotify.com').
 */
function normalizeMediaPayload(payload) {
  if (!isPlainObject(payload)) {
    return Object.freeze({ ok: false, error: 'invalid_payload' });
  }

  if (payload.source !== MEDIA_SOURCE_SPOTIFY_WEB) {
    return Object.freeze({ ok: false, error: 'unsupported_source' });
  }

  if (!isSpotifyWebUrl(payload.origin)) {
    return Object.freeze({ ok: false, error: 'invalid_origin' });
  }

  const title =
    typeof payload.title === 'string'
      ? payload.title.trim().slice(0, MAX_MEDIA_TITLE_LENGTH)
      : '';

  const artist =
    typeof payload.artist === 'string'
      ? payload.artist.trim().slice(0, MAX_MEDIA_ARTIST_LENGTH)
      : '';

  const isPlaying = Boolean(payload.isPlaying);
  const active = Boolean(payload.active) && (isPlaying || title.length > 0);

  return Object.freeze({
    ok: true,
    state: Object.freeze({
      active,
      isPlaying,
      title,
      artist,
      source: MEDIA_SOURCE_SPOTIFY_WEB,
      origin: SPOTIFY_WEB_ORIGIN,
    }),
  });
}

/**
 * Validates and freezes a media:command payload.
 */
function createMediaCommandPayload(command) {
  if (!ALLOWED_MEDIA_COMMANDS.has(command)) {
    throw new TypeError(`Unsupported media command: ${String(command)}`);
  }

  return Object.freeze({ command });
}

/**
 * Selects the preferred Spotify Web tab among multiple open tabs.
 * Priority: playing tabs first, then loaded paused tabs; ties broken by newest updatedAt, then largest tabId.
 */
function selectPreferredMediaTab(entries) {
  if (!Array.isArray(entries)) {
    return null;
  }

  const candidates = [];

  for (const entry of entries) {
    if (!isPlainObject(entry) || !isPositiveSafeInteger(entry.tabId)) {
      continue;
    }

    const title = typeof entry.title === 'string' ? entry.title.trim() : '';
    const isPlaying = Boolean(entry.isPlaying);
    const active = Boolean(entry.active) && (isPlaying || title.length > 0);

    if (!active) {
      continue;
    }

    const updatedAt =
      typeof entry.updatedAt === 'number' && Number.isFinite(entry.updatedAt)
        ? entry.updatedAt
        : 0;

    candidates.push({ entry, isPlaying, updatedAt });
  }

  if (candidates.length === 0) {
    return null;
  }

  candidates.sort(
    (a, b) =>
      Number(b.isPlaying) - Number(a.isPlaying) ||
      b.updatedAt - a.updatedAt ||
      b.entry.tabId - a.entry.tabId
  );

  return candidates[0].entry;
}

module.exports = Object.freeze({
  EMPTY_MEDIA_STATE,
  normalizeMediaPayload,
  createMediaCommandPayload,
  selectPreferredMediaTab,
});
