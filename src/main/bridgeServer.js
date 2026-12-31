'use strict';

const { WebSocket, WebSocketServer } = require('ws');
const {
  APP_NAME,
  PROTOCOL_VERSION,
  WS_MAX_PAYLOAD_BYTES,
  WS_HEARTBEAT_INTERVAL_MS,
  MESSAGE_TYPES,
} = require('../shared/constants');
const { createBridgeConfig } = require('../shared/validators');
const {
  isAllowedBridgeOrigin,
  encodeMessage,
  parseMessage,
} = require('../shared/bridgeProtocol');

/**
 * Loopback-only, CSWSH-protected WebSocket bridge server using `ws`.
 */
function createBridgeServer({ host, port, onMessage, onStatusChange } = {}) {
  const config = createBridgeConfig({ host, port });
  const clients = new Set();

  let server = null;
  let heartbeatTimer = null;
  let startingPromise = null;
  let running = false;
  let lastError = null;

  function getStatus() {
    return Object.freeze({
      running,
      host: config.host,
      port: config.port,
      url: config.url,
      clientCount: clients.size,
      lastError,
    });
  }

  function emitStatus() {
    if (typeof onStatusChange === 'function') {
      onStatusChange(getStatus());
    }
  }

  function clearHeartbeat() {
    if (heartbeatTimer !== null) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }

  function startHeartbeat() {
    clearHeartbeat();
    heartbeatTimer = setInterval(() => {
      for (const socket of clients) {
        if (socket.isAlive === false) {
          clients.delete(socket);
          socket.terminate();
          emitStatus();
          continue;
        }
        socket.isAlive = false;
        socket.ping();
      }
    }, WS_HEARTBEAT_INTERVAL_MS);

    if (typeof heartbeatTimer.unref === 'function') {
      heartbeatTimer.unref();
    }
  }

  function sendRaw(socket, encoded) {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    socket.send(encoded);
    return true;
  }

  function sendTo(socket, type, payload = {}) {
    const encoded = encodeMessage(type, payload);
    return sendRaw(socket, encoded);
  }

  function broadcast(type, payload = {}) {
    const encoded = encodeMessage(type, payload);
    let sentCount = 0;
    for (const socket of clients) {
      if (sendRaw(socket, encoded)) {
        sentCount += 1;
      }
    }
    return sentCount;
  }

  function handleConnection(socket) {
    socket.isAlive = true;
    clients.add(socket);
    emitStatus();

    socket.on('pong', () => {
      socket.isAlive = true;
    });

    socket.on('message', (data) => {
      const result = parseMessage(data);
      if (!result.ok) {
        return;
      }

      const { message } = result;
      if (message.type === MESSAGE_TYPES.HELLO) {
        sendTo(socket, MESSAGE_TYPES.HELLO_ACK, {
          server: APP_NAME,
          protocolVersion: PROTOCOL_VERSION,
        });
      } else if (message.type === MESSAGE_TYPES.PING) {
        sendTo(socket, MESSAGE_TYPES.PONG, {
          serverTimeMs: Date.now(),
        });
      }

      if (typeof onMessage === 'function') {
        onMessage(message, socket);
      }
    });

    socket.on('close', () => {
      if (clients.delete(socket)) {
        emitStatus();
      }
    });

    socket.on('error', () => {
      // Socket errors are followed by close; avoid unhandled EventEmitter crashes.
    });
  }

  function start() {
    if (running) {
      return Promise.resolve(getStatus());
    }

    if (startingPromise !== null) {
      return startingPromise;
    }

    lastError = null;
    startingPromise = new Promise((resolve, reject) => {
      const wss = new WebSocketServer({
        host: config.host,
        port: config.port,
        maxPayload: WS_MAX_PAYLOAD_BYTES,
        verifyClient: ({ origin }, done) => {
          if (isAllowedBridgeOrigin(origin)) {
            done(true);
            return;
          }
          done(false, 403, 'Forbidden origin');
        },
      });

      const onStartupError = (err) => {
        wss.removeListener('listening', onListening);
        lastError = err && err.message ? err.message : String(err);
        running = false;
        server = null;
        startingPromise = null;
        try {
          wss.close();
        } catch {
          // Ignore close error on failed bind.
        }
        emitStatus();
        reject(new Error(`Failed to start WebSocket bridge on ${config.url}: ${lastError}`));
      };

      const onListening = () => {
        wss.removeListener('error', onStartupError);
        server = wss;
        running = true;
        startingPromise = null;

        wss.on('error', (err) => {
          lastError = err && err.message ? err.message : String(err);
          emitStatus();
        });
        wss.on('connection', handleConnection);
        startHeartbeat();
        emitStatus();
        resolve(getStatus());
      };

      wss.once('error', onStartupError);
      wss.once('listening', onListening);
    });

    return startingPromise;
  }

  async function stop() {
    clearHeartbeat();

    if (startingPromise !== null) {
      try {
        await startingPromise;
      } catch {
        // Failed startup already cleaned up.
      }
    }

    if (server === null) {
      const hadClients = clients.size > 0;
      clients.clear();
      if (running || hadClients) {
        running = false;
        emitStatus();
      }
      return;
    }

    const activeServer = server;
    server = null;
    running = false;

    for (const socket of clients) {
      socket.terminate();
    }
    clients.clear();

    await new Promise((resolve) => {
      activeServer.close(() => {
        resolve();
      });
    });

    emitStatus();
  }

  return Object.freeze({
    start,
    stop,
    broadcast,
    sendTo,
    getStatus,
  });
}

module.exports = Object.freeze({
  createBridgeServer,
});
