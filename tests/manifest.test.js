'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const extensionDir = path.join(__dirname, '..', 'chrome-extension');
const manifestPath = path.join(extensionDir, 'manifest.json');

test('chrome-extension/manifest.json is valid Manifest V3 referencing existing background.js', () => {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(raw);

  assert.equal(manifest.manifest_version, 3);
  assert.equal(typeof manifest.name, 'string');
  assert.ok(manifest.name.trim().length > 0, 'manifest.name must be non-empty');
  assert.equal(typeof manifest.version, 'string');
  assert.ok(manifest.version.trim().length > 0, 'manifest.version must be non-empty');

  assert.ok(
    manifest.background && typeof manifest.background.service_worker === 'string',
    'manifest.background.service_worker must be defined'
  );

  const workerPath = path.join(extensionDir, manifest.background.service_worker);
  assert.equal(fs.existsSync(workerPath), true, `Missing service worker file: ${workerPath}`);

  assert.deepEqual(manifest.permissions, ['tabs']);
  assert.equal(manifest.host_permissions, undefined);

  assert.ok(Array.isArray(manifest.content_scripts), 'content_scripts must be an array');
  assert.equal(manifest.content_scripts.length, 1);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://open.spotify.com/*']);
  assert.deepEqual(manifest.content_scripts[0].js, ['spotify-content.js']);
  assert.equal(manifest.content_scripts[0].run_at, 'document_idle');
  const contentScriptPath = path.join(extensionDir, 'spotify-content.js');
  assert.equal(fs.existsSync(contentScriptPath), true, `Missing content script: ${contentScriptPath}`);
});
