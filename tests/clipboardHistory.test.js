'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  formatClipboardPreview,
  createClipboardHistory,
} = require('../src/shared/clipboardHistory');

test('formatClipboardPreview collapses whitespace, truncates cleanly, and handles non-strings', () => {
  assert.equal(formatClipboardPreview(null), '');
  assert.equal(formatClipboardPreview('  hello\n\tworld  '), 'hello world');
  assert.equal(formatClipboardPreview('abcdef', 5), 'abcd…');
  assert.equal(formatClipboardPreview('abcde', 5), 'abcde');
});

test('createClipboardHistory validates options and supports defaults', () => {
  const defaults = createClipboardHistory();
  assert.deepEqual(defaults.getItems(), []);
  assert.equal(defaults.add('default test').added, true);

  assert.throws(() => createClipboardHistory({ maxItems: 0 }), RangeError);
  assert.throws(() => createClipboardHistory({ maxItems: 1.5 }), RangeError);
  assert.throws(() => createClipboardHistory({ maxTextLength: -1 }), RangeError);
  assert.throws(() => createClipboardHistory({ maxTextLength: '10' }), RangeError);
});

test('createClipboardHistory adds, deduplicates, truncates, caps, removes, and clears items', () => {
  const history = createClipboardHistory({ maxItems: 2, maxTextLength: 10 });

  assert.deepEqual(history.getItems(), []);
  assert.deepEqual(history.clear(), { cleared: false, items: [] });

  // Ignores empty/whitespace/non-string entries
  assert.deepEqual(history.add(''), { added: false, changed: false, items: [] });
  assert.deepEqual(history.add('   \n\t  '), { added: false, changed: false, items: [] });
  assert.deepEqual(history.add(null), { added: false, changed: false, items: [] });

  const first = history.add('first item', 100);
  assert.equal(first.added, true);
  assert.equal(first.changed, true);
  assert.equal(first.items.length, 1);
  assert.equal(first.items[0].id, 1);
  assert.equal(first.items[0].copiedAt, 100);
  assert.equal(Object.isFrozen(first), true);
  assert.equal(Object.isFrozen(first.items), true);
  assert.equal(Object.isFrozen(first.items[0]), true);

  // Adding identical top item is a no-op
  const duplicateTop = history.add('first item', 200);
  assert.equal(duplicateTop.added, false);
  assert.equal(duplicateTop.changed, false);

  // Adding second item with invalid timestamp falls back to numeric Date.now()
  const second = history.add('1234567890EXTRA', NaN);
  assert.equal(second.added, true);
  assert.equal(second.items[0].text, '1234567890');
  assert.equal(second.items[0].length, 10);
  assert.equal(typeof second.items[0].copiedAt, 'number');

  // Re-adding older item moves it to the front preserving its id
  const bumped = history.add('first item', 300);
  assert.equal(bumped.added, false);
  assert.equal(bumped.changed, true);
  assert.equal(bumped.items[0].id, 1);
  assert.equal(bumped.items[0].copiedAt, 300);
  assert.equal(bumped.items[1].text, '1234567890');

  // Adding third item evicts oldest to stay within maxItems: 2
  const third = history.add('third', 400);
  assert.equal(third.items.length, 2);
  assert.equal(third.items[0].text, 'third');
  assert.equal(third.items[1].text, 'first item');

  // getById checks valid and invalid IDs
  assert.equal(history.getById(1).text, 'first item');
  assert.equal(history.getById(999), null);
  assert.equal(history.getById(0), null);
  assert.equal(history.getById('1'), null);

  // remove checks invalid, missing, and valid IDs
  assert.equal(history.remove(0).removed, false);
  assert.equal(history.remove(999).removed, false);
  const removed = history.remove(1);
  assert.equal(removed.removed, true);
  assert.equal(removed.items.length, 1);

  // clear empties remaining items
  const cleared = history.clear();
  assert.equal(cleared.cleared, true);
  assert.deepEqual(cleared.items, []);
});
