'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const assetsDir = path.join(__dirname, '..', 'assets');
const iconPath = path.join(assetsDir, 'tray-icon.png');
const icoPath = path.join(assetsDir, 'icon.ico');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

test('assets/tray-icon.png exists and is a valid 32x32 PNG image', () => {
  assert.equal(fs.existsSync(iconPath), true, `Missing tray icon: ${iconPath}`);

  const data = fs.readFileSync(iconPath);
  assert.ok(data.length > 24, 'PNG file must be larger than signature + IHDR');
  assert.deepEqual(data.subarray(0, 8), PNG_SIGNATURE);

  const ihdrType = data.subarray(12, 16).toString('ascii');
  assert.equal(ihdrType, 'IHDR');

  const width = data.readUInt32BE(16);
  const height = data.readUInt32BE(20);
  assert.equal(width, 32);
  assert.equal(height, 32);
});

test('assets/icon.ico exists and embeds 16, 32, 48, and 256 PNG frames', () => {
  assert.equal(fs.existsSync(icoPath), true, `Missing app icon: ${icoPath}`);

  const data = fs.readFileSync(icoPath);
  assert.ok(data.length > 6 + 16 * 4, 'ICO file must contain header and 4 directory entries');
  assert.deepEqual(data.subarray(0, 4), Buffer.from([0x00, 0x00, 0x01, 0x00]));

  const imageCount = data.readUInt16LE(4);
  assert.equal(imageCount, 4);

  const sizes = [];
  for (let i = 0; i < imageCount; i += 1) {
    const pos = 6 + i * 16;
    const width = data[pos] === 0 ? 256 : data[pos];
    const height = data[pos + 1] === 0 ? 256 : data[pos + 1];
    assert.equal(width, height);
    sizes.push(width);

    const bytesInRes = data.readUInt32LE(pos + 8);
    const offset = data.readUInt32LE(pos + 12);
    assert.ok(bytesInRes > 8 && offset + bytesInRes <= data.length);
    assert.deepEqual(data.subarray(offset, offset + 8), PNG_SIGNATURE);
  }

  assert.deepEqual(sizes, [16, 32, 48, 256]);
});
