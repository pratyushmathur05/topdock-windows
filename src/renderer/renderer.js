'use strict';

(function initTopDockRenderer() {
  const dockShell = document.getElementById('dock-shell');
  const tabsStrip = document.getElementById('tabs-strip');
  const mediaWidget = document.getElementById('media-widget');
  const mediaMeta = document.getElementById('media-meta');
  const mediaTitle = document.getElementById('media-title');
  const mediaArtist = document.getElementById('media-artist');
  const mediaPlayPauseBtn = document.getElementById('media-play-pause');

  const btnWifi = document.getElementById('btn-wifi');
  const btnBluetooth = document.getElementById('btn-bluetooth');
  const btnVolume = document.getElementById('btn-volume');
  const btnBrightness = document.getElementById('btn-brightness');
  const btnClipboard = document.getElementById('btn-clipboard');
  const btnSettings = document.getElementById('btn-settings');
  const clipboardCount = document.getElementById('clipboard-count');
  const btnClipboardClear = document.getElementById('btn-clipboard-clear');
  const clipboardStatus = document.getElementById('clipboard-status');
  const clipboardList = document.getElementById('clipboard-list');
  const clipboardEmpty = document.getElementById('clipboard-empty');
  const controlPopover = document.getElementById('control-popover');
  const btnMute = document.getElementById('btn-mute');
  const volumeSlider = document.getElementById('volume-slider');
  const volumeValue = document.getElementById('volume-value');
  const brightnessSlider = document.getElementById('brightness-slider');
  const brightnessValue = document.getElementById('brightness-value');
  const brightnessNotice = document.getElementById('brightness-notice');

  const btnSettingsReset = document.getElementById('btn-settings-reset');
  const settingOpacity = document.getElementById('setting-opacity');
  const settingOpacityValue = document.getElementById('setting-opacity-value');
  const settingHoverDelay = document.getElementById('setting-hover-delay');
  const settingHoverDelayValue = document.getElementById('setting-hover-delay-value');
  const settingAutohideDelay = document.getElementById('setting-autohide-delay');
  const settingAutohideDelayValue = document.getElementById('setting-autohide-delay-value');
  const settingStartup = document.getElementById('setting-startup');
  const settingsNote = document.getElementById('settings-note');

  const btnWifiRefresh = document.getElementById('btn-wifi-refresh');
  const wifiToggle = document.getElementById('wifi-toggle');
  const wifiStatusMsg = document.getElementById('wifi-status-msg');
  const wifiConnectedCard = document.getElementById('wifi-connected-card');
  const wifiNetworksList = document.getElementById('wifi-networks-list');
  const wifiLocationHint = document.getElementById('wifi-location-hint');
  const btnWifiSettings = document.getElementById('btn-wifi-settings');

  const btnBtRefresh = document.getElementById('btn-bt-refresh');
  const bluetoothToggle = document.getElementById('bluetooth-toggle');
  const btStatusMsg = document.getElementById('bt-status-msg');
  const btConnectedSection = document.getElementById('bt-connected-section');
  const btConnectedList = document.getElementById('bt-connected-list');
  const btPairedSection = document.getElementById('bt-paired-section');
  const btPairedList = document.getElementById('bt-paired-list');
  const btEmpty = document.getElementById('bt-empty');
  const btnBtSettings = document.getElementById('btn-bt-settings');

  if (!dockShell) {
    return;
  }

  dockShell.dataset.visible = 'false';

  const bridge = window.topdock;
  if (!bridge) {
    return;
  }

  const WRITE_THROTTLE_MS = 100;
  const SYSTEM_REFRESH_COOLDOWN_MS = 5000;
  const cleanups = [];
  let activePanel = null;
  let clipboardStatusTimer = null;
  let currentMuted = false;
  let wifiEnabled = false;
  let wifiSupported = null;
  let wifiBusy = false;
  let bluetoothEnabled = false;
  let bluetoothSupported = null;
  let bluetoothBusy = false;
  let lastSystemRefreshMs = null;
  let volumeThrottleTimer = null;
  let pendingVolume = null;
  let brightnessThrottleTimer = null;
  let pendingBrightness = null;

  function setActivePanel(panel) {
    activePanel =
      panel === 'volume' ||
      panel === 'brightness' ||
      panel === 'wifi' ||
      panel === 'bluetooth' ||
      panel === 'clipboard' ||
      panel === 'settings'
        ? panel
        : null;

    if (btnWifi) {
      btnWifi.setAttribute('aria-expanded', activePanel === 'wifi' ? 'true' : 'false');
    }
    if (btnBluetooth) {
      btnBluetooth.setAttribute('aria-expanded', activePanel === 'bluetooth' ? 'true' : 'false');
    }
    if (btnVolume) {
      btnVolume.setAttribute('aria-expanded', activePanel === 'volume' ? 'true' : 'false');
    }
    if (btnBrightness) {
      btnBrightness.setAttribute('aria-expanded', activePanel === 'brightness' ? 'true' : 'false');
    }
    if (btnClipboard) {
      btnClipboard.setAttribute('aria-expanded', activePanel === 'clipboard' ? 'true' : 'false');
    }
    if (btnSettings) {
      btnSettings.setAttribute('aria-expanded', activePanel === 'settings' ? 'true' : 'false');
    }
    if (controlPopover) {
      controlPopover.dataset.panel = activePanel || '';
      controlPopover.hidden = activePanel === null;
    }
  }

  function clearThrottleTimers() {
    if (volumeThrottleTimer !== null) {
      clearTimeout(volumeThrottleTimer);
      volumeThrottleTimer = null;
    }
    if (brightnessThrottleTimer !== null) {
      clearTimeout(brightnessThrottleTimer);
      brightnessThrottleTimer = null;
    }
    pendingVolume = null;
    pendingBrightness = null;
  }

  function renderVolumeState(volume, muted) {
    if (typeof muted === 'boolean') {
      currentMuted = muted;
    }
    const validVolume = typeof volume === 'number' && Number.isFinite(volume);

    if (btnMute) {
      btnMute.dataset.muted = currentMuted ? 'true' : 'false';
      const muteLabel = currentMuted ? 'Unmute' : 'Mute';
      btnMute.setAttribute('aria-label', muteLabel);
      btnMute.title = muteLabel;
    }

    if (validVolume && volumeSlider) {
      volumeSlider.value = String(volume);
    }

    const displayText = currentMuted ? 'Muted' : validVolume ? `${volume}%` : '--%';
    if (volumeValue) {
      volumeValue.textContent = displayText;
    }
    if (btnVolume) {
      btnVolume.title = currentMuted
        ? 'Volume: Muted'
        : validVolume
          ? `Volume: ${volume}%`
          : 'Volume';
    }
  }

  function renderBrightnessState(brightness, supported) {
    if (supported === false) {
      if (brightnessSlider) {
        brightnessSlider.disabled = true;
      }
      if (brightnessNotice) {
        brightnessNotice.hidden = false;
      }
      if (brightnessValue) {
        brightnessValue.textContent = 'N/A';
      }
      if (btnBrightness) {
        btnBrightness.title = 'Brightness: Unavailable';
      }
      return;
    }

    const validBrightness = typeof brightness === 'number' && Number.isFinite(brightness);
    if (brightnessSlider) {
      brightnessSlider.disabled = false;
      if (validBrightness) {
        brightnessSlider.value = String(brightness);
      }
    }
    if (brightnessNotice) {
      brightnessNotice.hidden = true;
    }
    if (brightnessValue) {
      brightnessValue.textContent = validBrightness ? `${brightness}%` : '--%';
    }
    if (btnBrightness) {
      btnBrightness.title = validBrightness ? `Brightness: ${brightness}%` : 'Brightness';
    }
  }

  function renderRadioButton(button, label, supported, enabled, error, busy) {
    if (!button) {
      return;
    }

    button.dataset.busy = busy ? 'true' : 'false';
    button.dataset.error = error ? 'true' : 'false';

    if (supported === false) {
      button.disabled = false;
      button.dataset.supported = 'false';
      button.dataset.enabled = 'false';
      button.title = `${label}: Unavailable`;
      return;
    }

    button.disabled = false;
    button.dataset.supported = supported === true ? 'true' : 'unknown';

    const isOn = Boolean(enabled);
    button.dataset.enabled = isOn ? 'true' : 'false';

    if (error) {
      button.title = `${label}: ${error}`;
    } else if (supported === true) {
      button.title = `${label}: ${isOn ? 'On' : 'Off'}`;
    } else {
      button.title = label;
    }
  }

  function syncQuickListSwitches() {
    if (wifiToggle) {
      wifiToggle.disabled = wifiBusy || wifiSupported === false;
      wifiToggle.setAttribute('aria-checked', wifiEnabled ? 'true' : 'false');
    }
    if (bluetoothToggle) {
      bluetoothToggle.disabled = bluetoothBusy || bluetoothSupported === false;
      bluetoothToggle.setAttribute('aria-checked', bluetoothEnabled ? 'true' : 'false');
    }
  }

  function setStatusMessage(el, message) {
    if (!el) {
      return;
    }
    if (message) {
      el.textContent = message;
      el.hidden = false;
    } else {
      el.textContent = '';
      el.hidden = true;
    }
  }

  function renderWifiDetails(details) {
    if (!wifiConnectedCard || !wifiNetworksList || !wifiLocationHint) {
      return;
    }

    wifiConnectedCard.replaceChildren();
    wifiNetworksList.replaceChildren();
    wifiLocationHint.hidden = true;

    if (!wifiEnabled) {
      wifiConnectedCard.hidden = true;
      const offEl = document.createElement('div');
      offEl.className = 'ql-empty';
      offEl.textContent = wifiSupported === false ? 'No Wi-Fi adapter detected' : 'Wi-Fi is turned off';
      wifiNetworksList.appendChild(offEl);
      return;
    }

    if (!details || typeof details !== 'object') {
      wifiConnectedCard.hidden = true;
      return;
    }

    if (details.error) {
      setStatusMessage(wifiStatusMsg, details.error);
    } else {
      setStatusMessage(wifiStatusMsg, '');
    }

    if (details.connected && details.ssid) {
      wifiConnectedCard.hidden = false;
      const main = document.createElement('div');
      main.className = 'ql-row-main';

      const titleWrap = document.createElement('div');
      titleWrap.className = 'ql-row-title-wrap';
      const dot = document.createElement('span');
      dot.className = 'ql-dot';
      dot.dataset.connected = 'true';
      const nameEl = document.createElement('span');
      nameEl.className = 'ql-row-name';
      nameEl.textContent = details.ssid;
      titleWrap.append(dot, nameEl);

      const meta = document.createElement('span');
      meta.className = 'ql-row-meta';
      const parts = ['Connected'];
      if (typeof details.signal === 'number') {
        parts.push(`${details.signal}%`);
      }
      if (details.authentication) {
        parts.push(details.authentication);
      }
      meta.textContent = parts.join(' • ');

      main.append(titleWrap, meta);

      const disconnectBtn = document.createElement('button');
      disconnectBtn.type = 'button';
      disconnectBtn.className = 'ql-action-btn';
      disconnectBtn.textContent = 'Disconnect';
      disconnectBtn.addEventListener('click', () => {
        if (typeof bridge.disconnectWifi !== 'function') {
          return;
        }
        disconnectBtn.disabled = true;
        bridge
          .disconnectWifi()
          .then((res) => {
            if (res && !res.ok) {
              setStatusMessage(wifiStatusMsg, res.error || 'Failed to disconnect');
            }
            refreshWifiDetails();
          })
          .catch(() => {
            setStatusMessage(wifiStatusMsg, 'Failed to disconnect');
            disconnectBtn.disabled = false;
          });
      });

      wifiConnectedCard.append(main, disconnectBtn);
    } else {
      wifiConnectedCard.hidden = true;
    }

    if (details.locationRequired) {
      wifiLocationHint.hidden = false;
      return;
    }

    const networks = Array.isArray(details.networks)
      ? details.networks.filter((net) => !net.connected)
      : [];

    if (networks.length === 0) {
      if (!details.connected) {
        const emptyEl = document.createElement('div');
        emptyEl.className = 'ql-empty';
        emptyEl.textContent = 'No Wi-Fi networks found';
        wifiNetworksList.appendChild(emptyEl);
      }
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const net of networks) {
      const row = document.createElement('div');
      row.className = 'ql-row';

      const main = document.createElement('div');
      main.className = 'ql-row-main';

      const nameEl = document.createElement('span');
      nameEl.className = 'ql-row-name';
      nameEl.textContent = net.ssid;

      const meta = document.createElement('span');
      meta.className = 'ql-row-meta';
      const parts = [];
      if (typeof net.signal === 'number') {
        parts.push(`${net.signal}%`);
      }
      parts.push(net.secured ? 'Secured' : 'Open');
      meta.textContent = parts.join(' • ');

      main.append(nameEl, meta);

      const connectBtn = document.createElement('button');
      connectBtn.type = 'button';
      connectBtn.className = 'ql-action-btn';
      connectBtn.textContent = 'Connect';
      connectBtn.addEventListener('click', () => {
        if (typeof bridge.connectWifi !== 'function') {
          return;
        }
        connectBtn.disabled = true;
        setStatusMessage(wifiStatusMsg, '');
        bridge
          .connectWifi(net.ssid)
          .then((res) => {
            if (res && !res.ok) {
              setStatusMessage(wifiStatusMsg, res.error || 'Could not connect');
            }
            refreshWifiDetails();
          })
          .catch(() => {
            setStatusMessage(wifiStatusMsg, 'Could not connect');
            connectBtn.disabled = false;
          });
      });

      row.append(main, connectBtn);
      fragment.appendChild(row);
    }

    wifiNetworksList.appendChild(fragment);
  }

  function refreshWifiDetails() {
    if (typeof bridge.getWifiDetails !== 'function') {
      return;
    }
    if (btnWifiRefresh) {
      btnWifiRefresh.disabled = true;
    }
    bridge
      .getWifiDetails()
      .then((details) => {
        renderWifiDetails(details);
      })
      .catch(() => {
        setStatusMessage(wifiStatusMsg, 'Could not scan Wi-Fi networks');
      })
      .finally(() => {
        if (btnWifiRefresh) {
          btnWifiRefresh.disabled = false;
        }
      });
  }

  function createBluetoothDeviceRow(device) {
    const row = document.createElement('div');
    row.className = 'ql-row';

    const main = document.createElement('div');
    main.className = 'ql-row-main';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'ql-row-title-wrap';
    const dot = document.createElement('span');
    dot.className = 'ql-dot';
    dot.dataset.connected = device.connected ? 'true' : 'false';
    const nameEl = document.createElement('span');
    nameEl.className = 'ql-row-name';
    nameEl.textContent = device.name;
    titleWrap.append(dot, nameEl);

    const meta = document.createElement('span');
    meta.className = 'ql-row-meta';
    const parts = [device.connected ? 'Connected' : 'Paired'];
    if (typeof device.battery === 'number') {
      parts.push(`${device.battery}% battery`);
    }
    meta.textContent = parts.join(' • ');

    main.append(titleWrap, meta);
    row.appendChild(main);
    return row;
  }

  function renderBluetoothDevices(result) {
    if (!btConnectedSection || !btConnectedList || !btPairedSection || !btPairedList || !btEmpty) {
      return;
    }

    btConnectedList.replaceChildren();
    btPairedList.replaceChildren();
    btConnectedSection.hidden = true;
    btPairedSection.hidden = true;
    btEmpty.hidden = true;

    if (!bluetoothEnabled) {
      btEmpty.textContent =
        bluetoothSupported === false ? 'No Bluetooth adapter detected' : 'Bluetooth is turned off';
      btEmpty.hidden = false;
      return;
    }

    if (!result || typeof result !== 'object') {
      return;
    }

    if (!result.ok && result.error) {
      setStatusMessage(btStatusMsg, result.error);
    } else {
      setStatusMessage(btStatusMsg, '');
    }

    const devices = Array.isArray(result.devices) ? result.devices : [];
    const connected = devices.filter((d) => d.connected);
    const paired = devices.filter((d) => !d.connected);

    if (connected.length > 0) {
      btConnectedSection.hidden = false;
      const frag = document.createDocumentFragment();
      for (const dev of connected) {
        frag.appendChild(createBluetoothDeviceRow(dev));
      }
      btConnectedList.appendChild(frag);
    }

    if (paired.length > 0) {
      btPairedSection.hidden = false;
      const frag = document.createDocumentFragment();
      for (const dev of paired) {
        frag.appendChild(createBluetoothDeviceRow(dev));
      }
      btPairedList.appendChild(frag);
    }

    if (connected.length === 0 && paired.length === 0) {
      btEmpty.textContent = 'No paired Bluetooth devices';
      btEmpty.hidden = false;
    }
  }

  function refreshBluetoothDevices() {
    if (typeof bridge.getBluetoothDevices !== 'function') {
      return;
    }
    if (btnBtRefresh) {
      btnBtRefresh.disabled = true;
    }
    bridge
      .getBluetoothDevices()
      .then((result) => {
        renderBluetoothDevices(result);
      })
      .catch(() => {
        setStatusMessage(btStatusMsg, 'Could not read Bluetooth devices');
      })
      .finally(() => {
        if (btnBtRefresh) {
          btnBtRefresh.disabled = false;
        }
      });
  }

  function applySystemState(state) {
    if (!state || typeof state !== 'object') {
      return;
    }
    renderVolumeState(state.volume, state.muted);
    renderBrightnessState(state.brightness, state.brightnessSupported);

    wifiSupported = state.wifiSupported;
    if (typeof state.wifiEnabled === 'boolean') {
      wifiEnabled = state.wifiEnabled;
    }
    renderRadioButton(btnWifi, 'Wi-Fi', wifiSupported, wifiEnabled, state.wifiError, wifiBusy);

    bluetoothSupported = state.bluetoothSupported;
    if (typeof state.bluetoothEnabled === 'boolean') {
      bluetoothEnabled = state.bluetoothEnabled;
    }
    renderRadioButton(
      btnBluetooth,
      'Bluetooth',
      bluetoothSupported,
      bluetoothEnabled,
      state.bluetoothError,
      bluetoothBusy
    );
    syncQuickListSwitches();
  }

  function refreshSystemState({ force = false } = {}) {
    if (typeof bridge.getSystemState !== 'function') {
      return;
    }
    const nowMs = Date.now();
    if (!force && lastSystemRefreshMs !== null && nowMs - lastSystemRefreshMs < SYSTEM_REFRESH_COOLDOWN_MS) {
      return;
    }
    lastSystemRefreshMs = nowMs;
    bridge.getSystemState().then(applySystemState).catch(() => {});
  }

  function toggleRadio(kind) {
    const isWifi = kind === 'wifi';
    const button = isWifi ? btnWifi : btnBluetooth;
    const label = isWifi ? 'Wi-Fi' : 'Bluetooth';
    const busy = isWifi ? wifiBusy : bluetoothBusy;
    const supported = isWifi ? wifiSupported : bluetoothSupported;
    const current = isWifi ? wifiEnabled : bluetoothEnabled;
    const setter = isWifi ? bridge.setWifi : bridge.setBluetooth;

    if (busy || supported === false || typeof setter !== 'function') {
      return;
    }

    const nextEnabled = !current;
    if (isWifi) {
      wifiBusy = true;
    } else {
      bluetoothBusy = true;
    }
    renderRadioButton(button, label, supported, current, null, true);

    setter(nextEnabled)
      .then((res) => {
        const nextSupported = res && res.supported !== null ? res.supported : supported;
        const resolvedEnabled = res && typeof res.enabled === 'boolean' ? res.enabled : current;
        const error = res && !res.ok ? res.error || 'Toggle failed' : null;

        if (isWifi) {
          wifiSupported = nextSupported;
          wifiEnabled = resolvedEnabled;
          wifiBusy = false;
          renderRadioButton(btnWifi, 'Wi-Fi', wifiSupported, wifiEnabled, error, false);
          setStatusMessage(wifiStatusMsg, error || '');
          syncQuickListSwitches();
          if (activePanel === 'wifi') {
            refreshWifiDetails();
          }
        } else {
          bluetoothSupported = nextSupported;
          bluetoothEnabled = resolvedEnabled;
          bluetoothBusy = false;
          renderRadioButton(btnBluetooth, 'Bluetooth', bluetoothSupported, bluetoothEnabled, error, false);
          setStatusMessage(btStatusMsg, error || '');
          syncQuickListSwitches();
          if (activePanel === 'bluetooth') {
            refreshBluetoothDevices();
          }
        }
      })
      .catch(() => {
        if (isWifi) {
          wifiBusy = false;
          renderRadioButton(btnWifi, 'Wi-Fi', wifiSupported, wifiEnabled, 'Toggle failed', false);
          setStatusMessage(wifiStatusMsg, 'Toggle failed');
          syncQuickListSwitches();
        } else {
          bluetoothBusy = false;
          renderRadioButton(btnBluetooth, 'Bluetooth', bluetoothSupported, bluetoothEnabled, 'Toggle failed', false);
          setStatusMessage(btStatusMsg, 'Toggle failed');
          syncQuickListSwitches();
        }
      });
  }

  function applySettingsResponse(response) {
    if (!response || typeof response !== 'object') {
      return;
    }
    const settings = response.settings;
    if (settings && typeof settings === 'object') {
      if (typeof settings.glassOpacity === 'number' && Number.isFinite(settings.glassOpacity)) {
        document.documentElement.style.setProperty('--dock-glass-opacity', String(settings.glassOpacity));
        const pct = Math.round(settings.glassOpacity * 100);
        if (settingOpacity) {
          settingOpacity.value = String(pct);
        }
        if (settingOpacityValue) {
          settingOpacityValue.textContent = `${pct}%`;
        }
      }
      if (typeof settings.hoverTriggerDelayMs === 'number') {
        if (settingHoverDelay) {
          settingHoverDelay.value = String(settings.hoverTriggerDelayMs);
        }
        if (settingHoverDelayValue) {
          settingHoverDelayValue.textContent = `${settings.hoverTriggerDelayMs} ms`;
        }
      }
      if (typeof settings.autoHideDelayMs === 'number') {
        if (settingAutohideDelay) {
          settingAutohideDelay.value = String(settings.autoHideDelayMs);
        }
        if (settingAutohideDelayValue) {
          settingAutohideDelayValue.textContent = `${settings.autoHideDelayMs} ms`;
        }
      }
      if (settingStartup && typeof settings.launchAtStartup === 'boolean') {
        settingStartup.checked = settings.launchAtStartup;
      }
    }

    if (settingsNote) {
      if (response.saved === false) {
        settingsNote.textContent = 'Could not save settings locally';
        settingsNote.hidden = false;
      } else if (response.startup && response.startup.reason === 'dev_mode') {
        settingsNote.textContent = 'Startup registration activates in the packaged .exe';
        settingsNote.hidden = false;
      } else {
        settingsNote.textContent = '';
        settingsNote.hidden = true;
      }
    }
  }

  function refreshSettings() {
    if (typeof bridge.getSettings !== 'function') {
      return;
    }
    bridge.getSettings().then(applySettingsResponse).catch(() => {});
  }

  function togglePanel(panel) {
    const nextPanel = activePanel === panel ? null : panel;
    setActivePanel(nextPanel);

    const setPanelPromise =
      typeof bridge.setPanel === 'function' ? bridge.setPanel(nextPanel) : Promise.resolve();

    setPanelPromise
      .then(() => {
        if (nextPanel === 'settings') {
          refreshSettings();
        } else if (nextPanel === 'clipboard') {
          refreshClipboardHistory();
        } else if (nextPanel === 'wifi') {
          refreshSystemState({ force: true });
          refreshWifiDetails();
        } else if (nextPanel === 'bluetooth') {
          refreshSystemState({ force: true });
          refreshBluetoothDevices();
        } else if (nextPanel !== null) {
          refreshSystemState({ force: true });
        }
      })
      .catch(() => {});
  }

  function flushVolumeWrite(level) {
    if (volumeThrottleTimer !== null) {
      clearTimeout(volumeThrottleTimer);
      volumeThrottleTimer = null;
    }
    pendingVolume = null;

    if (typeof bridge.setVolume !== 'function') {
      return;
    }
    bridge
      .setVolume(level)
      .then((res) => {
        if (res && res.ok) {
          renderVolumeState(res.volume, res.muted);
        }
      })
      .catch(() => {});
  }

  function scheduleVolumeWrite(level) {
    pendingVolume = level;
    if (volumeThrottleTimer !== null) {
      return;
    }
    volumeThrottleTimer = setTimeout(() => {
      const target = pendingVolume;
      volumeThrottleTimer = null;
      pendingVolume = null;
      if (target !== null) {
        flushVolumeWrite(target);
      }
    }, WRITE_THROTTLE_MS);
  }

  function flushBrightnessWrite(level) {
    if (brightnessThrottleTimer !== null) {
      clearTimeout(brightnessThrottleTimer);
      brightnessThrottleTimer = null;
    }
    pendingBrightness = null;

    if (typeof bridge.setBrightness !== 'function') {
      return;
    }
    bridge
      .setBrightness(level)
      .then((res) => {
        if (res && res.ok) {
          renderBrightnessState(res.brightness, res.supported);
        }
      })
      .catch(() => {});
  }

  function scheduleBrightnessWrite(level) {
    pendingBrightness = level;
    if (brightnessThrottleTimer !== null) {
      return;
    }
    brightnessThrottleTimer = setTimeout(() => {
      const target = pendingBrightness;
      brightnessThrottleTimer = null;
      pendingBrightness = null;
      if (target !== null) {
        flushBrightnessWrite(target);
      }
    }, WRITE_THROTTLE_MS);
  }

  if (typeof bridge.onVisibilityChange === 'function') {
    cleanups.push(
      bridge.onVisibilityChange(({ visible }) => {
        dockShell.dataset.visible = visible ? 'true' : 'false';
        if (visible) {
          refreshSystemState();
        } else {
          clearThrottleTimers();
          setActivePanel(null);
        }
      })
    );
  }

  if (btnWifi) {
    btnWifi.addEventListener('click', () => togglePanel('wifi'));
  }

  if (btnBluetooth) {
    btnBluetooth.addEventListener('click', () => togglePanel('bluetooth'));
  }

  if (wifiToggle) {
    wifiToggle.addEventListener('click', () => toggleRadio('wifi'));
  }

  if (bluetoothToggle) {
    bluetoothToggle.addEventListener('click', () => toggleRadio('bluetooth'));
  }

  if (btnWifiRefresh) {
    btnWifiRefresh.addEventListener('click', () => refreshWifiDetails());
  }

  if (btnBtRefresh) {
    btnBtRefresh.addEventListener('click', () => refreshBluetoothDevices());
  }

  if (btnWifiSettings) {
    btnWifiSettings.addEventListener('click', () => {
      if (typeof bridge.openSettingsPage === 'function') {
        bridge.openSettingsPage('wifi').catch(() => {});
      }
    });
  }

  if (btnBtSettings) {
    btnBtSettings.addEventListener('click', () => {
      if (typeof bridge.openSettingsPage === 'function') {
        bridge.openSettingsPage('bluetooth').catch(() => {});
      }
    });
  }

  if (btnVolume) {
    btnVolume.addEventListener('click', () => togglePanel('volume'));
  }

  if (btnBrightness) {
    btnBrightness.addEventListener('click', () => togglePanel('brightness'));
  }

  if (btnClipboard) {
    btnClipboard.addEventListener('click', () => togglePanel('clipboard'));
  }

  if (btnClipboardClear) {
    btnClipboardClear.addEventListener('click', () => {
      if (typeof bridge.clearClipboardHistory !== 'function') {
        return;
      }
      bridge
        .clearClipboardHistory()
        .then((res) => {
          if (res && Array.isArray(res.items)) {
            renderClipboardHistory(res.items);
          }
          showClipboardStatus('Cleared clipboard history');
        })
        .catch(() => {});
    });
  }

  if (btnSettings) {
    btnSettings.addEventListener('click', () => togglePanel('settings'));
  }

  if (settingOpacity) {
    settingOpacity.addEventListener('input', () => {
      const pct = Number(settingOpacity.value);
      const opacity = Math.round(pct) / 100;
      document.documentElement.style.setProperty('--dock-glass-opacity', String(opacity));
      if (settingOpacityValue) {
        settingOpacityValue.textContent = `${pct}%`;
      }
    });
    settingOpacity.addEventListener('change', () => {
      const opacity = Math.round(Number(settingOpacity.value)) / 100;
      if (typeof bridge.updateSettings === 'function') {
        bridge.updateSettings({ glassOpacity: opacity }).then(applySettingsResponse).catch(() => {});
      }
    });
  }

  if (settingHoverDelay) {
    settingHoverDelay.addEventListener('input', () => {
      if (settingHoverDelayValue) {
        settingHoverDelayValue.textContent = `${settingHoverDelay.value} ms`;
      }
    });
    settingHoverDelay.addEventListener('change', () => {
      if (typeof bridge.updateSettings === 'function') {
        bridge
          .updateSettings({ hoverTriggerDelayMs: Number(settingHoverDelay.value) })
          .then(applySettingsResponse)
          .catch(() => {});
      }
    });
  }

  if (settingAutohideDelay) {
    settingAutohideDelay.addEventListener('input', () => {
      if (settingAutohideDelayValue) {
        settingAutohideDelayValue.textContent = `${settingAutohideDelay.value} ms`;
      }
    });
    settingAutohideDelay.addEventListener('change', () => {
      if (typeof bridge.updateSettings === 'function') {
        bridge
          .updateSettings({ autoHideDelayMs: Number(settingAutohideDelay.value) })
          .then(applySettingsResponse)
          .catch(() => {});
      }
    });
  }

  if (settingStartup) {
    settingStartup.addEventListener('change', () => {
      if (typeof bridge.updateSettings === 'function') {
        bridge
          .updateSettings({ launchAtStartup: Boolean(settingStartup.checked) })
          .then(applySettingsResponse)
          .catch(() => {});
      }
    });
  }

  if (btnSettingsReset) {
    btnSettingsReset.addEventListener('click', () => {
      if (typeof bridge.resetSettings === 'function') {
        bridge.resetSettings().then(applySettingsResponse).catch(() => {});
      }
    });
  }

  if (btnMute) {
    btnMute.addEventListener('click', () => {
      const nextMuted = !currentMuted;
      renderVolumeState(Number(volumeSlider ? volumeSlider.value : NaN), nextMuted);
      if (typeof bridge.setMuted === 'function') {
        bridge
          .setMuted(nextMuted)
          .then((res) => {
            if (res && res.ok) {
              renderVolumeState(res.volume, res.muted);
            }
          })
          .catch(() => {});
      }
    });
  }

  if (volumeSlider) {
    volumeSlider.addEventListener('input', () => {
      const level = Number(volumeSlider.value);
      renderVolumeState(level, false);
      scheduleVolumeWrite(level);
    });
    volumeSlider.addEventListener('change', () => {
      const level = Number(volumeSlider.value);
      renderVolumeState(level, currentMuted);
      flushVolumeWrite(level);
    });
  }

  if (brightnessSlider) {
    brightnessSlider.addEventListener('input', () => {
      const level = Number(brightnessSlider.value);
      renderBrightnessState(level, true);
      scheduleBrightnessWrite(level);
    });
    brightnessSlider.addEventListener('change', () => {
      const level = Number(brightnessSlider.value);
      renderBrightnessState(level, true);
      flushBrightnessWrite(level);
    });
  }

  function formatDisplayTitle(tab) {
    if (tab && typeof tab.title === 'string' && tab.title.trim().length > 0) {
      return tab.title.trim();
    }
    if (tab && typeof tab.host === 'string' && tab.host.trim().length > 0) {
      return tab.host.trim();
    }
    return 'New Tab';
  }

  function renderTabs(snapshot) {
    if (!tabsStrip) {
      return;
    }

    const tabs = snapshot && Array.isArray(snapshot.tabs) ? snapshot.tabs : [];
    tabsStrip.replaceChildren();

    if (tabs.length === 0) {
      tabsStrip.dataset.hasTabs = 'false';
      const emptyEl = document.createElement('span');
      emptyEl.className = 'tabs-empty';
      emptyEl.textContent = 'No active Chrome tabs';
      tabsStrip.appendChild(emptyEl);
      return;
    }

    tabsStrip.dataset.hasTabs = 'true';
    const fragment = document.createDocumentFragment();

    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tab-pill';
      btn.dataset.tabId = String(tab.id);
      btn.dataset.windowId = String(tab.windowId);
      btn.dataset.active = tab.active ? 'true' : 'false';
      btn.dataset.pinned = tab.pinned ? 'true' : 'false';

      if (tab.active) {
        btn.setAttribute('aria-current', 'true');
      }

      const displayTitle = formatDisplayTitle(tab);
      const tooltip =
        tab.host && displayTitle !== tab.host
          ? `${displayTitle} — ${tab.host}`
          : displayTitle;
      btn.title = tooltip;
      btn.setAttribute('aria-label', tooltip);

      const dot = document.createElement('span');
      dot.className = 'tab-dot';
      dot.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'tab-label';
      label.textContent = displayTitle;

      btn.append(dot, label);
      btn.addEventListener('click', () => {
        if (typeof bridge.switchTab === 'function') {
          bridge.switchTab({ tabId: tab.id, windowId: tab.windowId });
        }
      });

      fragment.appendChild(btn);
    }

    tabsStrip.appendChild(fragment);
  }

  function renderMedia(state) {
    if (!mediaWidget || !mediaTitle || !mediaArtist || !mediaMeta || !mediaPlayPauseBtn) {
      return;
    }

    const active = Boolean(state && state.active);
    if (!active) {
      mediaWidget.dataset.mediaActive = 'false';
      mediaWidget.dataset.playing = 'false';
      mediaTitle.textContent = '';
      mediaArtist.textContent = '';
      mediaMeta.title = '';
      mediaPlayPauseBtn.setAttribute('aria-label', 'Play');
      mediaPlayPauseBtn.title = 'Play';
      return;
    }

    const title = typeof state.title === 'string' ? state.title : '';
    const artist = typeof state.artist === 'string' ? state.artist : '';
    const isPlaying = Boolean(state.isPlaying);

    mediaWidget.dataset.mediaActive = 'true';
    mediaWidget.dataset.playing = isPlaying ? 'true' : 'false';
    mediaTitle.textContent = title || 'Spotify Web';
    mediaArtist.textContent = artist;
    mediaMeta.title = artist ? `${title || 'Spotify Web'} — ${artist}` : title || 'Spotify Web';

    const label = isPlaying ? 'Pause' : 'Play';
    mediaPlayPauseBtn.setAttribute('aria-label', label);
    mediaPlayPauseBtn.title = label;
  }

  if (tabsStrip) {
    tabsStrip.addEventListener(
      'wheel',
      (event) => {
        if (tabsStrip.scrollWidth <= tabsStrip.clientWidth) {
          return;
        }
        if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
          event.preventDefault();
          tabsStrip.scrollLeft += event.deltaY;
        }
      },
      { passive: false }
    );
  }

  if (mediaWidget) {
    const mediaButtons = mediaWidget.querySelectorAll('.media-btn[data-command]');
    for (const btn of mediaButtons) {
      btn.addEventListener('click', () => {
        const command = btn.dataset.command;
        if (command && typeof bridge.sendMediaCommand === 'function') {
          bridge.sendMediaCommand(command);
        }
      });
    }
  }

  if (typeof bridge.onTabsUpdate === 'function') {
    cleanups.push(bridge.onTabsUpdate(renderTabs));
  }

  if (typeof bridge.getTabs === 'function') {
    bridge.getTabs().then(renderTabs).catch(() => {
      renderTabs({ windowId: null, tabs: [] });
    });
  }

  if (typeof bridge.onMediaUpdate === 'function') {
    cleanups.push(bridge.onMediaUpdate(renderMedia));
  }

  if (typeof bridge.getMedia === 'function') {
    bridge.getMedia().then(renderMedia).catch(() => {
      renderMedia({ active: false });
    });
  }

  function showClipboardStatus(message) {
    if (!clipboardStatus) {
      return;
    }
    if (clipboardStatusTimer !== null) {
      clearTimeout(clipboardStatusTimer);
      clipboardStatusTimer = null;
    }
    if (!message) {
      clipboardStatus.textContent = '';
      clipboardStatus.hidden = true;
      return;
    }
    clipboardStatus.textContent = message;
    clipboardStatus.hidden = false;
    clipboardStatusTimer = setTimeout(() => {
      clipboardStatusTimer = null;
      clipboardStatus.textContent = '';
      clipboardStatus.hidden = true;
    }, 1800);
  }

  function renderClipboardHistory(items) {
    if (!clipboardList || !clipboardEmpty) {
      return;
    }
    const list = Array.isArray(items) ? items : [];
    clipboardList.replaceChildren();

    if (clipboardCount) {
      clipboardCount.textContent = String(list.length);
    }
    if (btnClipboardClear) {
      btnClipboardClear.disabled = list.length === 0;
    }
    if (list.length === 0) {
      clipboardEmpty.hidden = false;
      return;
    }

    clipboardEmpty.hidden = true;
    const fragment = document.createDocumentFragment();

    for (const item of list) {
      const row = document.createElement('div');
      row.className = 'cb-row';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'cb-copy-btn';
      const preview =
        typeof item.preview === 'string' && item.preview.length > 0
          ? item.preview
          : typeof item.text === 'string'
            ? item.text
            : '';
      copyBtn.textContent = preview;
      copyBtn.title = typeof item.text === 'string' ? item.text.slice(0, 500) : preview;
      copyBtn.addEventListener('click', () => {
        if (typeof bridge.copyClipboardItem !== 'function') {
          return;
        }
        bridge
          .copyClipboardItem(item.id)
          .then((res) => {
            if (res && res.ok) {
              showClipboardStatus('Copied to clipboard');
            }
          })
          .catch(() => {});
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'cb-remove-btn';
      removeBtn.textContent = '×';
      removeBtn.title = 'Remove item';
      removeBtn.setAttribute('aria-label', 'Remove clipboard item');
      removeBtn.addEventListener('click', () => {
        if (typeof bridge.removeClipboardItem !== 'function') {
          return;
        }
        bridge
          .removeClipboardItem(item.id)
          .then((res) => {
            if (res && Array.isArray(res.items)) {
              renderClipboardHistory(res.items);
            }
          })
          .catch(() => {});
      });

      row.append(copyBtn, removeBtn);
      fragment.appendChild(row);
    }

    clipboardList.appendChild(fragment);
  }

  function refreshClipboardHistory() {
    if (typeof bridge.getClipboardHistory !== 'function') {
      return;
    }
    bridge
      .getClipboardHistory()
      .then(renderClipboardHistory)
      .catch(() => {
        renderClipboardHistory([]);
      });
  }

  if (typeof bridge.onClipboardUpdate === 'function') {
    cleanups.push(bridge.onClipboardUpdate(renderClipboardHistory));
  }

  refreshClipboardHistory();
  refreshSettings();
  refreshSystemState({ force: true });

  window.addEventListener('beforeunload', () => {
    clearThrottleTimers();
    if (clipboardStatusTimer !== null) {
      clearTimeout(clipboardStatusTimer);
      clipboardStatusTimer = null;
    }
    for (const unsubscribe of cleanups) {
      if (typeof unsubscribe === 'function') {
        unsubscribe();
      }
    }
  });
})();
