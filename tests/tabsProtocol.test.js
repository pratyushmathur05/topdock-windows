'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_TABS_PER_SNAPSHOT,
  MAX_TAB_TITLE_LENGTH,
  MAX_TAB_HOST_LENGTH,
} = require('../src/shared/constants');
const {
  sanitizeTabHost,
  normalizeTabsPayload,
  createTabSwitchPayload,
  formatTabDisplayTitle,
} = require('../src/shared/tabsProtocol');

test('sanitizeTabHost extracts only lowercased http/https hostname capped at limit', () => {
  assert.equal(
    sanitizeTabHost('https://user:pass@DOCS.Example.COM:8443/path?token=secret#frag'),
    'docs.example.com'
  );
  assert.equal(sanitizeTabHost('http://localhost:3000/dashboard'), 'localhost');

  const longHost = `${'a'.repeat(MAX_TAB_HOST_LENGTH + 20)}.com`;
  assert.equal(sanitizeTabHost(`https://${longHost}/page`).length, MAX_TAB_HOST_LENGTH);

  for (const rejected of [
    'chrome://extensions',
    'about:blank',
    'file:///C:/secret.txt',
    'edge://settings',
    'data:text/html,hi',
    'not a url',
    '',
    null,
    undefined,
    123,
  ]) {
    assert.equal(sanitizeTabHost(rejected), '', `Expected ${String(rejected)} to return ''`);
  }
});

test('normalizeTabsPayload filters cross-window, dedupes, sorts, caps, and freezes output', () => {
  const longTitle = 'T'.repeat(MAX_TAB_TITLE_LENGTH + 25);
  const longHost = 'H'.repeat(MAX_TAB_HOST_LENGTH + 25);

  const result = normalizeTabsPayload({
    windowId: 10,
    tabs: [
      null,
      { id: 0, windowId: 10, title: 'bad id' },
      { id: 5, windowId: 99, title: 'wrong window' },
      { id: 3, windowId: 10, title: '  Third  ', host: `  ${longHost}  `, active: 1, pinned: 0, index: 2 },
      { id: 2, windowId: 10, title: longTitle, url: 'https://Sub.Example.org/secret?q=1', index: 1 },
      { id: 2, windowId: 10, title: 'duplicate should be dropped', index: 0 },
      { id: 1, windowId: 10, title: 42, host: 99, pinned: true, index: -5 },
      { id: 4, windowId: 10, title: 'tie b', index: 1 },
    ],
  });

  assert.equal(result.ok, true);
  assert.equal(Object.isFrozen(result), true);
  assert.equal(Object.isFrozen(result.snapshot), true);
  assert.equal(Object.isFrozen(result.snapshot.tabs), true);
  assert.equal(result.snapshot.windowId, 10);

  assert.deepEqual(
    result.snapshot.tabs.map((t) => t.id),
    [2, 4, 3, 1]
  );

  // Entry 2 derived host from url (stripping query/path) and capped title
  assert.equal(result.snapshot.tabs[0].host, 'sub.example.org');
  assert.equal(result.snapshot.tabs[0].title.length, MAX_TAB_TITLE_LENGTH);
  assert.equal(Object.isFrozen(result.snapshot.tabs[0]), true);

  // Entry 3 capped and lowercased host, coerced booleans
  assert.equal(result.snapshot.tabs[2].title, 'Third');
  assert.equal(result.snapshot.tabs[2].host.length, MAX_TAB_HOST_LENGTH);
  assert.equal(result.snapshot.tabs[2].host, 'h'.repeat(MAX_TAB_HOST_LENGTH));
  assert.equal(result.snapshot.tabs[2].active, true);
  assert.equal(result.snapshot.tabs[2].pinned, false);

  // Entry 1 coerced non-string title/host and fell back negative index to array position (6)
  assert.equal(result.snapshot.tabs[3].title, '');
  assert.equal(result.snapshot.tabs[3].host, '');
  assert.equal(result.snapshot.tabs[3].index, 6);
  assert.equal(result.snapshot.tabs[3].pinned, true);
});

test('normalizeTabsPayload allows null windowId and caps snapshots at MAX_TABS_PER_SNAPSHOT', () => {
  const empty = normalizeTabsPayload({ windowId: null, tabs: [] });
  assert.deepEqual(empty, { ok: true, snapshot: { windowId: null, tabs: [] } });

  const manyTabs = [];
  for (let i = 1; i <= MAX_TABS_PER_SNAPSHOT + 15; i += 1) {
    manyTabs.push({ id: i, windowId: 7, title: `Tab ${i}`, index: i });
  }
  const capped = normalizeTabsPayload({ windowId: 7, tabs: manyTabs });
  assert.equal(capped.ok, true);
  assert.equal(capped.snapshot.tabs.length, MAX_TABS_PER_SNAPSHOT);
});

test('normalizeTabsPayload rejects invalid top-level inputs without throwing', () => {
  assert.deepEqual(normalizeTabsPayload(null), { ok: false, error: 'invalid_payload' });
  assert.deepEqual(normalizeTabsPayload([]), { ok: false, error: 'invalid_payload' });
  assert.deepEqual(normalizeTabsPayload({ windowId: 0, tabs: [] }), {
    ok: false,
    error: 'invalid_window_id',
  });
  assert.deepEqual(normalizeTabsPayload({ windowId: '1', tabs: [] }), {
    ok: false,
    error: 'invalid_window_id',
  });
  assert.deepEqual(normalizeTabsPayload({ windowId: 1, tabs: 'nope' }), {
    ok: false,
    error: 'invalid_tabs',
  });
});

test('createTabSwitchPayload validates positive safe integers and freezes output', () => {
  const payload = createTabSwitchPayload({ tabId: 42, windowId: 7 });
  assert.deepEqual(payload, { tabId: 42, windowId: 7 });
  assert.equal(Object.isFrozen(payload), true);

  for (const bad of [0, -1, 1.5, '1', null, undefined, NaN]) {
    assert.throws(() => createTabSwitchPayload({ tabId: bad, windowId: 1 }), TypeError);
    assert.throws(() => createTabSwitchPayload({ tabId: 1, windowId: bad }), TypeError);
  }
  assert.throws(() => createTabSwitchPayload(), TypeError);
});

test('formatTabDisplayTitle prefers title, then host, then New Tab', () => {
  assert.equal(formatTabDisplayTitle({ title: '  Docs  ', host: 'example.com' }), 'Docs');
  assert.equal(formatTabDisplayTitle({ title: '   ', host: '  example.com  ' }), 'example.com');
  assert.equal(formatTabDisplayTitle({ title: '', host: '' }), 'New Tab');
  assert.equal(formatTabDisplayTitle(null), 'New Tab');
  assert.equal(formatTabDisplayTitle(undefined), 'New Tab');
});
