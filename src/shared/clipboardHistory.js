'use strict';

const {
  MAX_CLIPBOARD_ITEMS,
  MAX_CLIPBOARD_TEXT_LENGTH,
  CLIPBOARD_PREVIEW_MAX_LENGTH,
} = require('./constants');

function assertPositiveInteger(value, name) {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer, received: ${String(value)}`);
  }
  return value;
}

/**
 * Formats a compact single-line preview for clipboard rows without losing raw text.
 */
function formatClipboardPreview(text, maxLength = CLIPBOARD_PREVIEW_MAX_LENGTH) {
  if (typeof text !== 'string') {
    return '';
  }

  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) {
    return collapsed;
  }

  return `${collapsed.slice(0, maxLength - 1)}…`;
}

/**
 * Creates an in-memory, privacy-first clipboard text history store.
 * History is intentionally never written to disk to avoid persisting secrets.
 */
function createClipboardHistory(options = {}) {
  const maxItems =
    options.maxItems === undefined
      ? MAX_CLIPBOARD_ITEMS
      : assertPositiveInteger(options.maxItems, 'maxItems');
  const maxTextLength =
    options.maxTextLength === undefined
      ? MAX_CLIPBOARD_TEXT_LENGTH
      : assertPositiveInteger(options.maxTextLength, 'maxTextLength');

  let nextId = 1;
  let items = [];

  function snapshot() {
    return Object.freeze(items.slice());
  }

  function add(rawText, timestampMs = Date.now()) {
    if (typeof rawText !== 'string' || rawText.trim().length === 0) {
      return Object.freeze({ added: false, changed: false, items: snapshot() });
    }

    const text = rawText.length > maxTextLength ? rawText.slice(0, maxTextLength) : rawText;
    const copiedAt =
      typeof timestampMs === 'number' && Number.isFinite(timestampMs) ? timestampMs : Date.now();

    const existingIndex = items.findIndex((entry) => entry.text === text);
    if (existingIndex === 0) {
      return Object.freeze({ added: false, changed: false, items: snapshot() });
    }

    const id = existingIndex > 0 ? items[existingIndex].id : nextId++;
    if (existingIndex > 0) {
      items.splice(existingIndex, 1);
    }

    const entry = Object.freeze({
      id,
      text,
      preview: formatClipboardPreview(text),
      copiedAt,
      length: text.length,
    });

    items.unshift(entry);
    if (items.length > maxItems) {
      items.length = maxItems;
    }

    return Object.freeze({
      added: existingIndex === -1,
      changed: true,
      items: snapshot(),
    });
  }

  function getItems() {
    return snapshot();
  }

  function getById(id) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      return null;
    }
    return items.find((entry) => entry.id === id) || null;
  }

  function remove(id) {
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
      return Object.freeze({ removed: false, items: snapshot() });
    }

    const index = items.findIndex((entry) => entry.id === id);
    if (index === -1) {
      return Object.freeze({ removed: false, items: snapshot() });
    }

    items.splice(index, 1);
    return Object.freeze({ removed: true, items: snapshot() });
  }

  function clear() {
    if (items.length === 0) {
      return Object.freeze({ cleared: false, items: snapshot() });
    }

    items = [];
    return Object.freeze({ cleared: true, items: snapshot() });
  }

  return Object.freeze({
    add,
    getItems,
    getById,
    remove,
    clear,
  });
}

module.exports = Object.freeze({
  formatClipboardPreview,
  createClipboardHistory,
});
