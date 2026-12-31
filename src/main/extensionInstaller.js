'use strict';

const fs = require('node:fs');
const path = require('node:path');

const EXTENSION_FILES = Object.freeze([
  'manifest.json',
  'background.js',
  'spotify-content.js',
]);

/**
 * Copies strictly the runtime Chrome extension files to a persistent target folder
 * so portable .exe users can load the unpacked extension across restarts.
 */
function installExtensionToFolder({ sourceDir, targetDir, fsImpl = fs } = {}) {
  if (typeof sourceDir !== 'string' || sourceDir.trim().length === 0) {
    return Object.freeze({
      ok: false,
      targetDir: typeof targetDir === 'string' ? targetDir : '',
      error: 'sourceDir must be a non-empty string',
    });
  }

  if (typeof targetDir !== 'string' || targetDir.trim().length === 0) {
    return Object.freeze({
      ok: false,
      targetDir: '',
      error: 'targetDir must be a non-empty string',
    });
  }

  try {
    fsImpl.mkdirSync(targetDir, { recursive: true });
    for (const fileName of EXTENSION_FILES) {
      const src = path.join(sourceDir, fileName);
      const dst = path.join(targetDir, fileName);
      fsImpl.copyFileSync(src, dst);
    }
    return Object.freeze({
      ok: true,
      targetDir,
      files: EXTENSION_FILES,
    });
  } catch (err) {
    return Object.freeze({
      ok: false,
      targetDir,
      error: err && err.message ? err.message : String(err),
    });
  }
}

module.exports = Object.freeze({
  EXTENSION_FILES,
  installExtensionToFolder,
});
