'use strict';

const {
  MAX_TABS_PER_SNAPSHOT,
  MAX_TAB_TITLE_LENGTH,
  MAX_TAB_HOST_LENGTH,
} = require('./constants');

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPositiveSafeInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/**
 * Extracts only the lowercased hostname from http:/https: URLs, truncated to MAX_TAB_HOST_LENGTH.
 * Never returns paths, query parameters, auth info, or hash tokens.
 */
function sanitizeTabHost(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    return '';
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.hostname.toLowerCase().slice(0, MAX_TAB_HOST_LENGTH);
  } catch {
    return '';
  }
}

/**
 * Validates and normalizes an untrusted tabs:update payload without throwing.
 * Enforces single-window snapshots, deduplication by tab ID, index sorting, and capping.
 */
function normalizeTabsPayload(payload) {
  if (!isPlainObject(payload)) {
    return Object.freeze({ ok: false, error: 'invalid_payload' });
  }

  const { windowId } = payload;
  if (windowId !== null && !isPositiveSafeInteger(windowId)) {
    return Object.freeze({ ok: false, error: 'invalid_window_id' });
  }

  if (!Array.isArray(payload.tabs)) {
    return Object.freeze({ ok: false, error: 'invalid_tabs' });
  }

  const seenIds = new Set();
  const normalized = [];

  for (let i = 0; i < payload.tabs.length; i += 1) {
    const entry = payload.tabs[i];
    if (!isPlainObject(entry)) {
      continue;
    }

    if (!isPositiveSafeInteger(entry.id) || !isPositiveSafeInteger(entry.windowId)) {
      continue;
    }

    if (windowId !== null && entry.windowId !== windowId) {
      continue;
    }

    if (seenIds.has(entry.id)) {
      continue;
    }
    seenIds.add(entry.id);

    const title =
      typeof entry.title === 'string'
        ? entry.title.trim().slice(0, MAX_TAB_TITLE_LENGTH)
        : '';

    let host = '';
    if (typeof entry.host === 'string' && entry.host.trim().length > 0) {
      host = entry.host.trim().toLowerCase().slice(0, MAX_TAB_HOST_LENGTH);
    } else if (typeof entry.url === 'string') {
      host = sanitizeTabHost(entry.url);
    }

    const index = Number.isInteger(entry.index) && entry.index >= 0 ? entry.index : i;

    normalized.push(
      Object.freeze({
        id: entry.id,
        windowId: entry.windowId,
        title,
        host,
        active: Boolean(entry.active),
        pinned: Boolean(entry.pinned),
        index,
      })
    );
  }

  normalized.sort((a, b) => a.index - b.index || a.id - b.id);
  const capped = normalized.slice(0, MAX_TABS_PER_SNAPSHOT);

  return Object.freeze({
    ok: true,
    snapshot: Object.freeze({
      windowId,
      tabs: Object.freeze(capped),
    }),
  });
}

/**
 * Validates and freezes a tab:switch command payload.
 */
function createTabSwitchPayload({ tabId, windowId } = {}) {
  if (!isPositiveSafeInteger(tabId)) {
    throw new TypeError(`tabId must be a positive safe integer, received: ${String(tabId)}`);
  }

  if (!isPositiveSafeInteger(windowId)) {
    throw new TypeError(`windowId must be a positive safe integer, received: ${String(windowId)}`);
  }

  return Object.freeze({ tabId, windowId });
}

/**
 * Returns the safest concise display label for a tab pill.
 */
function formatTabDisplayTitle(tab) {
  if (!tab || typeof tab !== 'object') {
    return 'New Tab';
  }

  if (typeof tab.title === 'string' && tab.title.trim().length > 0) {
    return tab.title.trim();
  }

  if (typeof tab.host === 'string' && tab.host.trim().length > 0) {
    return tab.host.trim();
  }

  return 'New Tab';
}

module.exports = Object.freeze({
  sanitizeTabHost,
  normalizeTabsPayload,
  createTabSwitchPayload,
  formatTabDisplayTitle,
});
