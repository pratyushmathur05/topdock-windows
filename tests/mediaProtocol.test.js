'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  SPOTIFY_WEB_ORIGIN,
  MEDIA_SOURCE_SPOTIFY_WEB,
  MAX_MEDIA_TITLE_LENGTH,
  MAX_MEDIA_ARTIST_LENGTH,
} = require('../src/shared/constants');
const {
  EMPTY_MEDIA_STATE,
  normalizeMediaPayload,
  createMediaCommandPayload,
  selectPreferredMediaTab,
} = require('../src/shared/mediaProtocol');

test('EMPTY_MEDIA_STATE matches Spotify Web defaults and is frozen', () => {
  assert.deepEqual(EMPTY_MEDIA_STATE, {
    active: false,
    isPlaying: false,
    title: '',
    artist: '',
    source: MEDIA_SOURCE_SPOTIFY_WEB,
    origin: SPOTIFY_WEB_ORIGIN,
  });
  assert.equal(Object.isFrozen(EMPTY_MEDIA_STATE), true);
});

test('normalizeMediaPayload accepts valid Spotify Web playing/paused payloads and enforces caps', () => {
  const longTitle = 'S'.repeat(MAX_MEDIA_TITLE_LENGTH + 20);
  const longArtist = 'A'.repeat(MAX_MEDIA_ARTIST_LENGTH + 20);

  const playing = normalizeMediaPayload({
    active: true,
    isPlaying: true,
    title: `  ${longTitle}  `,
    artist: `  ${longArtist}  `,
    source: MEDIA_SOURCE_SPOTIFY_WEB,
    origin: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC',
  });

  assert.equal(playing.ok, true);
  assert.equal(Object.isFrozen(playing), true);
  assert.equal(Object.isFrozen(playing.state), true);
  assert.equal(playing.state.active, true);
  assert.equal(playing.state.isPlaying, true);
  assert.equal(playing.state.title.length, MAX_MEDIA_TITLE_LENGTH);
  assert.equal(playing.state.artist.length, MAX_MEDIA_ARTIST_LENGTH);
  assert.equal(playing.state.source, MEDIA_SOURCE_SPOTIFY_WEB);
  assert.equal(playing.state.origin, SPOTIFY_WEB_ORIGIN);

  // Paused with title stays active
  const paused = normalizeMediaPayload({
    active: true,
    isPlaying: false,
    title: 'Track Name',
    artist: 42,
    source: MEDIA_SOURCE_SPOTIFY_WEB,
    origin: SPOTIFY_WEB_ORIGIN,
  });
  assert.equal(paused.ok, true);
  assert.equal(paused.state.active, true);
  assert.equal(paused.state.isPlaying, false);
  assert.equal(paused.state.artist, '');

  // Empty/logged-out Spotify page forces active: false
  const emptySpotify = normalizeMediaPayload({
    active: true,
    isPlaying: false,
    title: 123,
    artist: '',
    source: MEDIA_SOURCE_SPOTIFY_WEB,
    origin: SPOTIFY_WEB_ORIGIN,
  });
  assert.equal(emptySpotify.ok, true);
  assert.equal(emptySpotify.state.active, false);
  assert.equal(emptySpotify.state.title, '');
});

test('normalizeMediaPayload rejects non-Spotify sources, origins, and invalid envelopes', () => {
  assert.deepEqual(normalizeMediaPayload(null), { ok: false, error: 'invalid_payload' });
  assert.deepEqual(normalizeMediaPayload([]), { ok: false, error: 'invalid_payload' });

  for (const source of ['spotify-desktop', 'youtube', 'vlc', 'soundcloud', undefined, 123]) {
    assert.deepEqual(
      normalizeMediaPayload({ active: true, isPlaying: true, title: 'Song', source, origin: SPOTIFY_WEB_ORIGIN }),
      { ok: false, error: 'unsupported_source' }
    );
  }

  for (const origin of [
    'https://www.youtube.com/watch?v=1',
    'https://open.spotify.com.evil.com',
    'http://open.spotify.com',
    'spotify:track:123',
    '',
    null,
  ]) {
    assert.deepEqual(
      normalizeMediaPayload({ active: true, isPlaying: true, title: 'Song', source: MEDIA_SOURCE_SPOTIFY_WEB, origin }),
      { ok: false, error: 'invalid_origin' }
    );
  }
});

test('createMediaCommandPayload validates allowed commands and freezes output', () => {
  for (const cmd of ['play_pause', 'next', 'previous']) {
    const payload = createMediaCommandPayload(cmd);
    assert.deepEqual(payload, { command: cmd });
    assert.equal(Object.isFrozen(payload), true);
  }

  for (const bad of ['stop', 'play', 'pause', '', null, undefined, 123]) {
    assert.throws(() => createMediaCommandPayload(bad), TypeError);
  }
});

test('selectPreferredMediaTab prioritizes playing tabs, then newest updatedAt, then largest tabId', () => {
  assert.equal(selectPreferredMediaTab(null), null);
  assert.equal(selectPreferredMediaTab([]), null);

  assert.equal(
    selectPreferredMediaTab([
      null,
      { tabId: 0, active: true, isPlaying: true, title: 'Bad ID' },
      { tabId: 1, active: false, isPlaying: true, title: 'Inactive' },
      { tabId: 2, active: true, isPlaying: false, title: '   ' },
      { tabId: 3, active: true, isPlaying: false, title: 42 },
    ]),
    null
  );

  // Playing beats newer paused tab
  const winnerPlaying = selectPreferredMediaTab([
    { tabId: 10, updatedAt: 999, active: true, isPlaying: false, title: 'Paused New' },
    { tabId: 5, updatedAt: 100, active: true, isPlaying: true, title: 'Playing Old' },
  ]);
  assert.equal(winnerPlaying.tabId, 5);

  // Tie on playing -> newest finite updatedAt wins (non-finite treated as 0)
  const winnerUpdated = selectPreferredMediaTab([
    { tabId: 20, updatedAt: NaN, active: true, isPlaying: true, title: 'No Timestamp' },
    { tabId: 11, updatedAt: 500, active: true, isPlaying: true, title: 'Older' },
    { tabId: 12, updatedAt: 600, active: true, isPlaying: true, title: 'Newer' },
  ]);
  assert.equal(winnerUpdated.tabId, 12);

  // Tie on playing & updatedAt -> largest tabId wins
  const winnerTabId = selectPreferredMediaTab([
    { tabId: 3, updatedAt: 500, active: true, isPlaying: false, title: 'A' },
    { tabId: 9, updatedAt: 500, active: true, isPlaying: false, title: 'B' },
  ]);
  assert.equal(winnerTabId.tabId, 9);
});
