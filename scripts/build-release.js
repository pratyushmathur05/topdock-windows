'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { installExtensionToFolder } = require('../src/main/extensionInstaller');

const rootDir = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const version = pkg.version;

const releaseDir = path.join(rootDir, 'release');
const exeName = `TopDock-${version}-portable.exe`;
const zipName = `topdock-chrome-extension-${version}.zip`;
const exePath = path.join(releaseDir, exeName);
const zipPath = path.join(releaseDir, zipName);
const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function escapePowerShellSingleQuoted(value) {
  return value.replace(/'/g, "''");
}

function main() {
  fs.mkdirSync(releaseDir, { recursive: true });

  const stagingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'topdock-ext-stage-'));
  try {
    const copied = installExtensionToFolder({
      sourceDir: path.join(rootDir, 'chrome-extension'),
      targetDir: stagingDir,
    });
    if (!copied.ok) {
      throw new Error(`Failed to stage extension files: ${copied.error}`);
    }

    if (fs.existsSync(zipPath)) {
      fs.unlinkSync(zipPath);
    }

    const srcGlob = escapePowerShellSingleQuoted(path.join(stagingDir, '*'));
    const dstZip = escapePowerShellSingleQuoted(zipPath);
    const psScript = `Compress-Archive -Path '${srcGlob}' -DestinationPath '${dstZip}' -Force`;

    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { windowsHide: true, stdio: 'inherit' }
    );
  } finally {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }

  for (const required of [exePath, zipPath]) {
    if (!fs.existsSync(required) || fs.statSync(required).size === 0) {
      throw new Error(`Missing or empty release artifact: ${required}`);
    }
  }

  const lines = [
    `${sha256File(exePath)}  ${exeName}`,
    `${sha256File(zipPath)}  ${zipName}`,
  ];
  fs.writeFileSync(sumsPath, `${lines.join('\n')}\n`, 'utf8');

  console.log('Release artifacts verified:');
  for (const line of lines) {
    console.log(`  ${line}`);
  }
}

main();
