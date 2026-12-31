'use strict';

(function initSpotifyWebBridge() {
  const SPOTIFY_WEB_ORIGIN = 'https://open.spotify.com';
  if (window.location.origin !== SPOTIFY_WEB_ORIGIN) {
    return;
  }

  const MAX_TITLE_LENGTH = 100;
  const MAX_ARTIST_LENGTH = 100;
  const MUTATION_DEBOUNCE_MS = 150;
  const POLL_INTERVAL_MS = 1000;
  const COMMAND_REREAD_DELAY_MS = 250;

  let lastSerialized = '';
  let debounceTimer = null;
  let pollTimer = null;
  let rereadTimer = null;
  let observer = null;
  let stopped = false;

  function queryFirstText(selectors) {
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && typeof el.textContent === 'string') {
        const text = el.textContent.trim();
        if (text.length > 0) {
          return text;
        }
      }
    }
    return '';
  }

  function readPlayingState() {
    if (navigator.mediaSession && typeof navigator.mediaSession.playbackState === 'string') {
      if (navigator.mediaSession.playbackState === 'playing') {
        return true;
      }
      if (navigator.mediaSession.playbackState === 'paused') {
        return false;
      }
    }

    const playPauseBtn = document.querySelector('[data-testid="control-button-playpause"]');
    if (playPauseBtn) {
      const label = (playPauseBtn.getAttribute('aria-label') || '').toLowerCase();
      if (label.includes('pause')) {
        return true;
      }
      if (label.includes('play')) {
        return false;
      }
    }

    return false;
  }

  function readSpotifyState() {
    const metadata = navigator.mediaSession && navigator.mediaSession.metadata;

    const domTitle = queryFirstText([
      '[data-testid="context-item-info-title"] a',
      '[data-testid="context-item-info-title"]',
      '[data-testid="context-item-link"]',
    ]);
    const metaTitle = metadata && typeof metadata.title === 'string' ? metadata.title.trim() : '';
    const title = (domTitle || metaTitle).slice(0, MAX_TITLE_LENGTH);

    const domArtist = queryFirstText([
      '[data-testid="context-item-info-subtitles"]',
      '[data-testid="context-item-info-artist"]',
    ]);
    const metaArtist = metadata && typeof metadata.artist === 'string' ? metadata.artist.trim() : '';
    const artist = (domArtist || metaArtist).slice(0, MAX_ARTIST_LENGTH);

    const isPlaying = readPlayingState();
    const active = isPlaying || title.length > 0;

    return {
      active,
      isPlaying,
      title,
      artist,
      source: 'spotify-web',
      origin: SPOTIFY_WEB_ORIGIN,
    };
  }

  function safeSendRuntimeMessage(message) {
    if (stopped || typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) {
      return;
    }

    try {
      const result = chrome.runtime.sendMessage(message);
      if (result && typeof result.catch === 'function') {
        result.catch(() => {
          // Service worker may be asleep or extension context invalidated.
        });
      }
    } catch {
      cleanup();
    }
  }

  function emitState(force = false) {
    if (stopped) {
      return;
    }

    const state = readSpotifyState();
    const serialized = JSON.stringify(state);
    if (!force && serialized === lastSerialized) {
      return;
    }

    lastSerialized = serialized;
    safeSendRuntimeMessage({ type: 'spotify:state', state });
  }

  function scheduleEmit() {
    if (stopped || debounceTimer !== null) {
      return;
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      emitState();
    }, MUTATION_DEBOUNCE_MS);
  }

  function handleCommand(command) {
    const selectorByCommand = {
      play_pause: '[data-testid="control-button-playpause"]',
      next: '[data-testid="control-button-skip-forward"]',
      previous: '[data-testid="control-button-skip-back"]',
    };

    const selector = selectorByCommand[command];
    if (!selector) {
      return { ok: false, command };
    }

    const button = document.querySelector(selector);
    if (!button || typeof button.click !== 'function') {
      return { ok: false, command };
    }

    button.click();

    if (rereadTimer !== null) {
      clearTimeout(rereadTimer);
    }
    rereadTimer = setTimeout(() => {
      rereadTimer = null;
      emitState(true);
    }, COMMAND_REREAD_DELAY_MS);

    return { ok: true, command };
  }

  function cleanup() {
    if (stopped) {
      return;
    }
    stopped = true;

    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (rereadTimer !== null) {
      clearTimeout(rereadTimer);
      rereadTimer = null;
    }
    if (observer !== null) {
      observer.disconnect();
      observer = null;
    }
  }

  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (!message || message.type !== 'spotify:command') {
        return false;
      }
      sendResponse(handleCommand(message.command));
      return false;
    });
  }

  if (typeof MutationObserver !== 'undefined' && document.body) {
    observer = new MutationObserver(scheduleEmit);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label'],
    });
  }

  pollTimer = setInterval(() => emitState(), POLL_INTERVAL_MS);

  window.addEventListener('pagehide', () => {
    if (!stopped) {
      safeSendRuntimeMessage({ type: 'spotify:clear' });
    }
    cleanup();
  });

  emitState(true);
})();
