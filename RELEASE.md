# TopDock for Windows `v0.2.0`

**TopDock for Windows `v0.2.0`** adds an in-memory **Clipboard History** popover right inside the floating dock — alongside the **Wi-Fi & Bluetooth Quick Settings popovers**, **auto-hide state-sync fixes**, **Spotify Web-only media controls**, **focused-window Chrome tab switcher**, and **Windows Control Hub**.

## What's New in `v0.2.0`

- **Clipboard History Button & Popover (In-Memory Only)**
  - Click the new **Clipboard** icon button (beside Settings) to browse your recently copied text snippets (up to **25 items**, deduplicated, newest first).
  - One-click **copy back** to clipboard, per-item **`×` remove**, and **Clear** all button.
  - **Privacy-first:** history lives strictly in RAM (never written to disk) and renders strictly as plain text (`textContent`, zero `innerHTML`).
- **Auto-Hide Reliability Fix**
  - Fixed cases where the notch could stay stuck open after tray-click reveals, second-instance launches, settings updates, or late panel IPCs.
- **Included from Latest Build (`0.1.0` → `0.2.0`)**
  - **Wi-Fi Quick Settings Popover:** ON/OFF toggle, connected network + signal %, nearby available networks list, one-click connect (saved/open) & disconnect, Windows 11 Location Services hint, and Windows Wi-Fi settings shortcut.
  - **Bluetooth Quick Settings Popover:** ON/OFF toggle, connected & paired device lists with battery % when exposed by Windows, and Windows Bluetooth settings shortcut.

## Release Assets

| File | Size | SHA-256 |
| --- | ---: | --- |
| `TopDock-0.2.0-portable.exe` | 110,558,022 bytes (~105.4 MB) | `e0ef60c1741e8cc2d3656f80dbbbab5e3f92b86bb1216e7cba15a573a06341e1` |
| `topdock-chrome-extension-0.2.0.zip` | 5,816 bytes (~5.7 KB) | `64652d0ce46e87185291b0dd646ad9178b2932192da8f8de02f93cc61d7f289d` |
| `SHA256SUMS.txt` | 194 bytes | Checksums for both assets |

Verify locally in PowerShell:

```powershell
Get-FileHash .\TopDock-0.2.0-portable.exe -Algorithm SHA256
Get-FileHash .\topdock-chrome-extension-0.2.0.zip -Algorithm SHA256
```

## System Requirements

- **OS:** Windows 10 or Windows 11 (x64)
- **Runtime:** None — Node.js and npm are **not** required
- **Permissions:** Standard user (no Administrator/UAC prompt needed)
- **Browser (optional, for tabs & Spotify Web):** Google Chrome

## One-Click Download & Quick Start

1. Download and double-click **`TopDock-0.2.0-portable.exe`**.
   - **Windows SmartScreen:** Because this open-source build is unsigned, click **More info → Run anyway** if prompted.
2. Rest your mouse at the **top 4px edge** of your primary display to slide TopDock down (works over **F11 fullscreen** Chrome and VS Code without stealing focus or touching the native Windows taskbar).
3. *(Optional Chrome Extension — Tabs & Spotify Web)* Right-click the TopDock tray icon → **`Setup Chrome Extension...`** (opens the permanent extension folder in File Explorer), then in Chrome open `chrome://extensions` → enable **Developer mode** → **Load unpacked** and select that folder. *(Or extract `topdock-chrome-extension-0.2.0.zip` and load it unpacked.)*

## Full Feature Overview

- Hidden-by-default frosted-glass top-edge floating pill with cursor polling (never blocks top-edge clicks)
- Non-focus-stealing `'screen-saver'` overlay for F11 fullscreen apps + single-instance lock + System Tray controls
- **Clipboard History** popover (in-memory only, 25 items, copy back, remove, clear)
- **Wi-Fi & Bluetooth** Quick Settings popovers (WinRT radio toggles + `netsh`/PnP device discovery + `ms-settings:` links)
- **Volume slider & Mute toggle** (Windows Core Audio `IAudioEndpointVolume`)
- **Screen Brightness slider** (`root/WMI` `WmiMonitorBrightness`, gracefully disabled on unsupported external monitors)
- **Spotify Web-only** (`https://open.spotify.com`) Dynamic Island media widget (Previous / Play-Pause / Next; ignores YouTube, VLC, and Spotify desktop app)
- **Focused-window Chrome tab switcher** (privacy-safe hostname-only metadata, horizontal wheel scroll, XSS-safe DOM rendering)
- **Dock Settings** popover (Glass Opacity, Hover Delay, Auto-Hide Delay, Launch at Windows startup, Reset Defaults) with atomic `settings.json` persistence

## Privacy & Security

- Zero native C++/Rust addons (`dependencies`: `ws` only) — 100% inline ASAR-safe PowerShell `-EncodedCommand` scripts
- Loopback-only (`127.0.0.1:38912`), CSWSH-protected WebSocket bridge (`HTTP 403` for disallowed origins)
- Strictly sandboxed Electron renderer (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, strict CSP, zero `innerHTML`)
- Clipboard history is stored strictly in RAM and never written to disk

## Verification Summary

- `82/82` automated tests passing (`npm test`)
- `100.00%` line, branch, and function coverage across all `13` modules in `src/shared/`
- Portable `.exe` (`110,558,022` bytes) and extension zip (`5,816` bytes) built cleanly and checksum-verified via `SHA256SUMS.txt`

## Troubleshooting FAQ

- **Tray shows `Chrome Bridge: Waiting`:** Make sure **TopDock Companion** is loaded and enabled in `chrome://extensions`.
- **Spotify Web widget does not appear:** Play audio in a Chrome tab at `https://open.spotify.com` (refresh once if opened before loading the extension). The Spotify desktop app, YouTube, and VLC are intentionally ignored.
- **Nearby Wi-Fi networks missing on Windows 11:** Enable **Settings → Privacy & security → Location** so `netsh` can scan nearby SSIDs.
- **Brightness slider disabled:** External desktop monitors typically do not expose `WmiMonitorBrightness` over WMI; laptop internal displays are supported out of the box.
- **SmartScreen warning:** Unsigned open-source builds trigger Windows SmartScreen on first launch. Verify the SHA-256 hash against `SHA256SUMS.txt` and choose **More info → Run anyway**.
