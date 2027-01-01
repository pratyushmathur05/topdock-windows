# TopDock for Windows `v0.1.0`

First public release of **TopDock for Windows** — a lightweight, frosted-glass, macOS-inspired floating dock and Dynamic Island with a focused-window Chrome tab switcher, Spotify Web-only media controls, and built-in Windows Control Hub toggles.

## Release Assets

| File | Size | SHA-256 |
| --- | ---: | --- |
| `TopDock-0.1.0-portable.exe` | 110,580,303 bytes (~105.5 MB) | `404c3533470af8b0268615cb216802e13468e924d38fa59b5ae2322a36d8921f` |
| `topdock-chrome-extension-0.1.0.zip` | 5,816 bytes (~5.7 KB) | `64652d0ce46e87185291b0dd646ad9178b2932192da8f8de02f93cc61d7f289d` |
| `SHA256SUMS.txt` | 194 bytes | Checksums for both assets |

Verify locally in PowerShell:

```powershell
Get-FileHash .\TopDock-0.1.0-portable.exe -Algorithm SHA256
Get-FileHash .\topdock-chrome-extension-0.1.0.zip -Algorithm SHA256
```

## System Requirements

- **OS:** Windows 10 or Windows 11 (x64)
- **Runtime:** None — Node.js and npm are **not** required
- **Permissions:** Standard user (no Administrator/UAC prompt needed)
- **Browser (optional, for tabs & Spotify Web):** Google Chrome

## Quick Start

1. Download and double-click **`TopDock-0.1.0-portable.exe`**.
   - **Windows SmartScreen:** Because this build is unsigned, click **More info → Run anyway** if prompted.
2. Rest your mouse at the **top 4px edge** of your primary display to slide TopDock down (works over F11 fullscreen Chrome and VS Code without stealing focus).
3. *(Optional Chrome Extension)* Right-click the TopDock tray icon → **`Setup Chrome Extension...`** (opens the permanent extension folder in File Explorer), then in Chrome go to `chrome://extensions` → enable **Developer mode** → **Load unpacked** and select that folder. *(Alternatively, extract `topdock-chrome-extension-0.1.0.zip` and load it unpacked.)*

## What's Included in `v0.1.0`

- Hidden-by-default frosted-glass top-edge floating pill with cursor polling (never blocks top-edge clicks)
- Non-focus-stealing `'screen-saver'` overlay for F11 fullscreen apps + single-instance lock + System Tray controls
- Loopback-only (`127.0.0.1:38912`), CSWSH-protected WebSocket bridge (`HTTP 403` for disallowed origins)
- Focused-window Chrome tab switcher (privacy-safe hostname-only metadata, horizontal wheel scroll, XSS-safe DOM rendering)
- Spotify Web-only (`https://open.spotify.com`) Dynamic Island media widget (Previous / Play-Pause / Next; ignores YouTube, VLC, SoundCloud, and Spotify desktop app)
- Built-in Windows Control Hub (ASAR-safe inline PowerShell `-EncodedCommand`, zero native addons):
  - Volume slider & Mute toggle (Core Audio `IAudioEndpointVolume`)
  - Screen Brightness slider (`root/WMI` `WmiMonitorBrightness`, disabled gracefully on unsupported monitors)
  - Wi-Fi Quick Settings popover: ON/OFF toggle, connected network + signal %, nearby available networks list, one-click connect (saved/open) & disconnect, Location Services hint, and Windows Wi-Fi settings shortcut
  - Bluetooth Quick Settings popover: ON/OFF toggle, connected & paired device lists with battery % when exposed by Windows, and Windows Bluetooth settings shortcut
- Live Dock Settings popover (Glass Opacity, Hover Delay, Auto-Hide Delay, Launch at Windows startup, Reset Defaults) with atomic `settings.json` persistence

## Verification Summary

- `79/79` automated tests passing (`npm test`)
- `100.00%` line, branch, and function coverage across all `12` modules in `src/shared/`
- Includes auto-hide fix: manual/tray opens hand control back to auto-hide once hovered, `second-instance` peeks without locking open, settings updates preserve hover state, and late panel IPCs cannot re-expand a hidden dock
- Zero native runtime addons (`dependencies`: `ws` only)
- Built portable `.exe` smoke-tested in an isolated temporary directory with no `node_modules/` alongside it (`403` origin rejection, `hello`/`hello_ack`, `ping`/`pong`, clean exit, port `38912` released)

## Troubleshooting FAQ

- **Tray shows `Chrome Bridge: Waiting`:** Make sure the **TopDock Companion** extension is loaded in `chrome://extensions` and enabled. Open its *service worker* DevTools link to verify the handshake message.
- **Spotify Web widget does not appear:** Confirm you are playing audio in a Chrome tab at `https://open.spotify.com` (refresh the tab once after loading/reloading the extension). The Spotify desktop app, YouTube, and VLC are intentionally ignored.
- **Brightness slider is disabled:** External desktop monitors typically do not expose `WmiMonitorBrightness` over WMI; laptop internal displays are supported out of the box.
- **Extension stops working after restart:** If you loaded the extension from a temporary path, use the tray icon's **`Setup Chrome Extension...`** option so it lives permanently inside `%APPDATA%\TopDock\chrome-extension`.
- **SmartScreen warning:** Unsigned open-source builds trigger Windows SmartScreen on first launch. Verify the SHA-256 hash against `SHA256SUMS.txt` and choose **More info → Run anyway**.
