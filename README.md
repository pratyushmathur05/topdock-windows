# TopDock for Windows

[![Download v0.2.0](https://img.shields.io/badge/Download-TopDock%20v0.2.0%20(.exe)-3a86ff?style=for-the-badge)](https://github.com/pratyushmathur05/topdock-windows/releases/latest/download/TopDock-0.2.0-portable.exe)
[![All Releases](https://img.shields.io/badge/Releases-Latest-181717?style=for-the-badge)](https://github.com/pratyushmathur05/topdock-windows/releases/latest)

A lightweight, floating, macOS-inspired top-edge dock and Dynamic Island for Windows 10/11 — built with **Electron + `ws`** and a minimal Manifest V3 companion Chrome extension. Zero native C++/Rust addons, zero Node.js required for end users, and zero modification to the native Windows taskbar.

## Download & Run (One-Click)

- **Direct Windows download (x64):** [Download `TopDock-0.2.0-portable.exe`](https://github.com/pratyushmathur05/topdock-windows/releases/latest/download/TopDock-0.2.0-portable.exe)
- **Direct Chrome Extension zip:** [Download `topdock-chrome-extension-0.2.0.zip`](https://github.com/pratyushmathur05/topdock-windows/releases/latest/download/topdock-chrome-extension-0.2.0.zip)
- **All releases & SHA-256 checksums:** [GitHub Releases](https://github.com/pratyushmathur05/topdock-windows/releases/latest)

1. Click **`TopDock-0.2.0-portable.exe`** above to download (Windows 10/11 x64).
2. Double-click **`TopDock-0.2.0-portable.exe`** to launch.
   - No installer, no Node.js, no npm, and no Administrator/UAC prompt required.
   - TopDock starts invisibly in the Windows System Tray with tooltip `TopDock — Active`.
   - Move your cursor to the **top 4px edge** of your primary display (and hold ~150ms) to slide TopDock down — including over F11 fullscreen apps like Chrome and VS Code.
3. **Windows SmartScreen note:** Because this open-source build is currently unsigned, Windows may display *"Windows protected your PC"*. Click **More info → Run anyway** (you can verify integrity using `SHA256SUMS.txt`).

## Chrome Extension Setup (3 Steps)

TopDock works standalone for Volume, Brightness, Wi-Fi, Bluetooth, and Settings. To enable the **Focused-Window Chrome Tab Switcher** and **Spotify Web Media Widget**, install the companion extension:

1. Get the extension folder either way:
   - **Built-in (easiest):** Right-click the TopDock tray icon → **`Setup Chrome Extension...`** (copies the extension into a permanent folder in your user data directory and opens it in File Explorer).
   - **Manual:** Download and extract **`topdock-chrome-extension-0.2.0.zip`** from GitHub Releases.
2. Open Chrome and navigate to **`chrome://extensions`**, then enable **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select the extracted `chrome-extension` folder.

Right-click the TopDock tray icon to confirm it reads **`Chrome Bridge: Connected`**.

## Features

- **Frosted-glass top-edge floating pill** with smooth slide-down/slide-up reveal and cursor keep-alive polling (never blocks clicks on maximized browser tabs or window controls).
- **F11 fullscreen overlay & non-focus-stealing mode** (`showInactive()`, `focusable: false`, `'screen-saver'` always-on-top z-order, single-instance lock, and System Tray pause/resume/toggle/quit).
- **Focused-window Chrome tab switcher** listing tabs strictly from your currently or last-focused normal Chrome window, with horizontal wheel scrolling and one-click switching.
- **Spotify Web-only Dynamic Island media widget** (`https://open.spotify.com` only — ignores Spotify desktop app, YouTube, VLC, and SoundCloud) with animated equalizer and Previous / Play-Pause / Next controls.
- **Control Hub** powered strictly by built-in Windows APIs (inline ASAR-safe PowerShell `-EncodedCommand` — zero external `.ps1` files, zero admin/UAC):
  - **Volume & Mute** (Windows Core Audio `IAudioEndpointVolume`)
  - **Screen Brightness** (`root/WMI` `WmiMonitorBrightness`, gracefully disabled on unsupported external monitors)
  - **Wi-Fi Quick Settings popover** (WinRT toggle, connected network + signal %, nearby networks list, connect/disconnect, and `ms-settings:` link)
  - **Bluetooth Quick Settings popover** (WinRT toggle, connected & paired devices with battery % when exposed, and `ms-settings:` link)
- **Clipboard History popover** (in-memory only — up to 25 deduplicated snippets, one-click copy back, remove, and clear).
- **Dock Settings popover** with live Glass Opacity preview, Hover Delay, Auto-Hide Delay, Launch at Windows startup toggle, Reset Defaults, and atomic corruption-proof persistence to `userData/settings.json`.

## Privacy & Security

- **Loopback-only bridge:** WebSocket server binds strictly to `127.0.0.1:38912` (never `0.0.0.0` or external interfaces).
- **CSWSH protection:** Rejects unauthorized origins (`http://`, `https://`, `null`, malformed IDs) with HTTP `403`, enforces a 64 KiB payload cap, and validates versioned JSON envelopes.
- **Privacy-safe tab snapshots:** Only `http:`/`https:` hostnames are transmitted (never full URLs, query parameters, auth tokens, or remote favicons).
- **Spotify Web-only contract:** Content script matches strictly `https://open.spotify.com/*`, and both extension and main process independently validate `source === 'spotify-web'` and origin `https://open.spotify.com`.
- **Sandboxed Electron UI:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict CSP (`default-src 'self'; style-src 'self'; script-src 'self'`), and `textContent`-only DOM rendering (zero `innerHTML`).
- **Native Windows taskbar:** Never modified or hidden.

## Known Limitations

- **Frosted-glass blur on Windows:** Transparent Electron windows without native DWM Acrylic/Mica addons blur only content inside the window surface; smoked translucency keeps the dock legible over any wallpaper or app.
- **External desktop monitors:** Monitors without `WmiMonitorBrightness` over `root/WMI` gracefully display `Display brightness unavailable on this monitor`.
- **Spotify Web DOM drift:** Playback controls target Spotify Web's `data-testid` attributes with `navigator.mediaSession` metadata/state fallback.
- **Exclusive-fullscreen DirectX games:** Borderless overlays float above Chrome/VS Code F11 fullscreen, while exclusive-fullscreen games may suppress desktop overlays.
- **Per-call PowerShell latency:** Fresh `powershell.exe` calls take ~0.7–0.8s; single-flight write coalescing and optimistic UI keep sliders responsive.

## Local Development

### Prerequisites

- Windows 10/11 (x64)
- Node.js `>= 22.0.0` and npm

### Commands

```powershell
npm install
npm start
npm test
npm run test:coverage
npm run build:release
```

- `npm run test:coverage` enforces **100.00%** line, branch, and function coverage across all logic modules in `src/shared/`.
- `npm run build:release` builds `release/TopDock-0.2.0-portable.exe`, `release/topdock-chrome-extension-0.2.0.zip`, and `release/SHA256SUMS.txt`.

## Roadmap

| Task | Scope | Status |
| --- | --- | --- |
| Task 1 | Project Skeleton, Test Harness & GitHub-Ready Repo | Complete |
| Task 2 | Frosted-glass UI, Dock Layout & Top-Edge Hover Reveal | Complete |
| Task 3 | F11 Fullscreen Overlay, Non-Focus-Stealing Window & System Tray | Complete |
| Task 4 | Local Loopback WebSocket Bridge (`ws://127.0.0.1:38912`) | Complete |
| Task 5 | Chrome Focused-Window Tab Sync & Switching | Complete |
| Task 6 | `open.spotify.com`-Only Media Detection & Controls | Complete |
| Task 7 | Windows Brightness & Volume Controls | Complete |
| Task 8 | Windows Wi-Fi & Bluetooth Quick Controls | Complete |
| Task 9 | Settings Panel & Local JSON Persistence | Complete |
| Task 10 | Safe Full-System QA & Pre-Release Security Audit | Complete |
| Task 11 | One-Click Portable `.exe` Build, Extension Zip & Release Docs | Complete |
| Task 12 | Wi-Fi & Bluetooth Quick Settings Popovers | Complete |
| v0.2.0 | Clipboard History Popover & Auto-Hide Reliability Fix | Complete |

## License

MIT — see [LICENSE](LICENSE).
