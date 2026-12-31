'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { WebSocket } = require('ws');

const { APP_NAME, PROTOCOL_VERSION, MESSAGE_TYPES } = require('../src/shared/constants');
const { encodeMessage, parseMessage } = require('../src/shared/bridgeProtocol');
const { createBridgeServer } = require('../src/main/bridgeServer');

const VALID_EXT_ORIGIN = 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close((err) => {
        if (err) reject(err);
        else resolve(address.port);
      });
    });
  });
}

function openClient(url, options = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, options);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws) {
  return new Promise((resolve, reject) => {
    ws.once('message', (data) => {
      const parsed = parseMessage(data);
      resolve(parsed);
    });
    ws.once('error', reject);
  });
}

function waitForClose(ws) {
  return new Promise((resolve) => {
    if (ws.readyState === WebSocket.CLOSED) {
      resolve();
      return;
    }
    ws.once('close', () => resolve());
  });
}

function waitUntil(predicate, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const timer = setInterval(() => {
      if (predicate()) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - start > timeoutMs) {
        clearInterval(timer);
        reject(new Error('Timed out waiting for condition'));
      }
    }, 10);
  });
}

test('createBridgeServer rejects non-loopback host', () => {
  assert.throws(() => createBridgeServer({ host: '0.0.0.0' }), TypeError);
});

test('bridgeServer handles hello/ping, origin guard, invalid frames, broadcast, EADDRINUSE, and clean stop', async () => {
  const port = await getFreePort();
  const received = [];
  const statuses = [];

  const server = createBridgeServer({
    host: '127.0.0.1',
    port,
    onMessage: (message) => received.push(message),
    onStatusChange: (status) => statuses.push(status),
  });

  const startedStatus = await server.start();
  assert.equal(startedStatus.running, true);
  assert.equal(startedStatus.clientCount, 0);
  assert.equal(startedStatus.url, `ws://127.0.0.1:${port}`);

  // start() is idempotent
  const secondStart = await server.start();
  assert.equal(secondStart.running, true);

  // Disallowed origin rejected with 403
  await assert.rejects(
    () =>
      new Promise((resolve, reject) => {
        const evil = new WebSocket(startedStatus.url, { origin: 'https://evil.example' });
        evil.once('open', () => {
          evil.terminate();
          resolve();
        });
        evil.once('unexpected-response', (_req, res) => {
          reject(new Error(`HTTP_${res.statusCode}`));
        });
        evil.once('error', reject);
      }),
    /HTTP_403/
  );

  // Valid extension origin connects
  const client = await openClient(startedStatus.url, { origin: VALID_EXT_ORIGIN });
  await waitUntil(() => server.getStatus().clientCount === 1);

  // HELLO -> HELLO_ACK
  const ackPromise = nextMessage(client);
  client.send(encodeMessage(MESSAGE_TYPES.HELLO, { client: 'chrome-extension' }));
  const ack = await ackPromise;
  assert.equal(ack.ok, true);
  assert.deepEqual(ack.message, {
    v: PROTOCOL_VERSION,
    type: MESSAGE_TYPES.HELLO_ACK,
    payload: {
      server: APP_NAME,
      protocolVersion: PROTOCOL_VERSION,
    },
  });

  // PING -> PONG
  const pongPromise = nextMessage(client);
  client.send(encodeMessage(MESSAGE_TYPES.PING, { clientTimeMs: 1 }));
  const pong = await pongPromise;
  assert.equal(pong.ok, true);
  assert.equal(pong.message.type, MESSAGE_TYPES.PONG);
  assert.equal(typeof pong.message.payload.serverTimeMs, 'number');

  // Invalid frames are ignored safely without dropping client
  client.send('{malformed');
  client.send(JSON.stringify({ v: 99, type: 'hello', payload: {} }));
  client.send(JSON.stringify({ v: 1, type: 'unknown', payload: {} }));

  // Broadcast delivers to open client and returns count
  const broadcastPromise = nextMessage(client);
  const sentCount = server.broadcast(MESSAGE_TYPES.PING, { fromServer: true });
  assert.equal(sentCount, 1);
  const broadcastMsg = await broadcastPromise;
  assert.equal(broadcastMsg.ok, true);
  assert.deepEqual(broadcastMsg.message.payload, { fromServer: true });

  // Duplicate server on same port rejects cleanly (EADDRINUSE)
  const conflictServer = createBridgeServer({ host: '127.0.0.1', port });
  await assert.rejects(() => conflictServer.start(), /Failed to start WebSocket bridge/);
  assert.equal(conflictServer.getStatus().running, false);
  assert.ok(conflictServer.getStatus().lastError);
  await conflictServer.stop();

  // First server stays healthy and tracks disconnect
  client.close();
  await waitForClose(client);
  await waitUntil(() => server.getStatus().clientCount === 0);

  assert.ok(received.some((m) => m.type === MESSAGE_TYPES.HELLO));
  assert.ok(received.some((m) => m.type === MESSAGE_TYPES.PING));
  assert.ok(statuses.length >= 3);

  // stop() is idempotent and releases port
  await server.stop();
  await server.stop();
  assert.equal(server.getStatus().running, false);

  // Port can be rebound immediately after stop
  const rebound = createBridgeServer({ host: '127.0.0.1', port });
  await rebound.start();
  await rebound.stop();
});

test('bridgeServer forwards tabs:update and broadcasts tab:switch', async () => {
  const port = await getFreePort();
  const received = [];

  const server = createBridgeServer({
    host: '127.0.0.1',
    port,
    onMessage: (message) => received.push(message),
  });

  const status = await server.start();
  const client = await openClient(status.url, { origin: VALID_EXT_ORIGIN });
  await waitUntil(() => server.getStatus().clientCount === 1);

  const tabsPayload = {
    windowId: 12,
    tabs: [
      { id: 101, windowId: 12, title: 'GitHub', host: 'github.com', active: true, pinned: false, index: 0 },
    ],
  };
  client.send(encodeMessage(MESSAGE_TYPES.TABS_UPDATE, tabsPayload));
  await waitUntil(() => received.some((m) => m.type === MESSAGE_TYPES.TABS_UPDATE));

  const tabsMsg = received.find((m) => m.type === MESSAGE_TYPES.TABS_UPDATE);
  assert.deepEqual(tabsMsg.payload, tabsPayload);

  const switchPromise = nextMessage(client);
  const sent = server.broadcast(MESSAGE_TYPES.TAB_SWITCH, { tabId: 101, windowId: 12 });
  assert.equal(sent, 1);
  const switchMsg = await switchPromise;
  assert.equal(switchMsg.ok, true);
  assert.deepEqual(switchMsg.message, {
    v: PROTOCOL_VERSION,
    type: MESSAGE_TYPES.TAB_SWITCH,
    payload: { tabId: 101, windowId: 12 },
  });

  client.close();
  await waitForClose(client);
  await server.stop();
});

test('bridgeServer forwards media:update and broadcasts media:command', async () => {
  const port = await getFreePort();
  const received = [];

  const server = createBridgeServer({
    host: '127.0.0.1',
    port,
    onMessage: (message) => received.push(message),
  });

  const status = await server.start();
  const client = await openClient(status.url, { origin: VALID_EXT_ORIGIN });
  await waitUntil(() => server.getStatus().clientCount === 1);

  const mediaPayload = {
    active: true,
    isPlaying: true,
    title: 'Midnight City',
    artist: 'M83',
    source: 'spotify-web',
    origin: 'https://open.spotify.com',
  };
  client.send(encodeMessage(MESSAGE_TYPES.MEDIA_UPDATE, mediaPayload));
  await waitUntil(() => received.some((m) => m.type === MESSAGE_TYPES.MEDIA_UPDATE));

  const mediaMsg = received.find((m) => m.type === MESSAGE_TYPES.MEDIA_UPDATE);
  assert.deepEqual(mediaMsg.payload, mediaPayload);

  const cmdPromise = nextMessage(client);
  const sent = server.broadcast(MESSAGE_TYPES.MEDIA_COMMAND, { command: 'play_pause' });
  assert.equal(sent, 1);
  const cmdMsg = await cmdPromise;
  assert.equal(cmdMsg.ok, true);
  assert.deepEqual(cmdMsg.message, {
    v: PROTOCOL_VERSION,
    type: MESSAGE_TYPES.MEDIA_COMMAND,
    payload: { command: 'play_pause' },
  });

  client.close();
  await waitForClose(client);
  await server.stop();
});
