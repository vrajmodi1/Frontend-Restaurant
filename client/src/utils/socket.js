import { io } from 'socket.io-client';
import { isDevMockMode } from '../dev/mockConfig.js';
import { createMockStaffSocket } from '../dev/mockSocket.js';
import { fetchGuestSocketTicket, getAccessToken, performSilentRefresh } from './api.js';
import { SOCKET_URL } from './config.js';

const activeStaffSockets = new Set();

export function disconnectAllStaffSockets() {
  for (const sock of [...activeStaffSockets]) {
    try {
      sock.io.opts.reconnection = false;
      sock.disconnect();
    } catch {
      // ignore socket teardown error
    }
    activeStaffSockets.delete(sock);
  }
}

/**
 * Create an authenticated staff Socket.IO connection that:
 * - Always supplies the latest in-memory JWT access token on every reconnect.
 * - Attempts one silent JWT refresh on UNAUTHORIZED handshake failures
 *   (e.g., after the 15-minute access token expires) before reconnecting.
 * - Stops cleanly on revoked sessions or exhausted retry budget (no infinite loops).
 * - Is tracked globally so Sign Out immediately disconnects all active staff sockets.
 */
export function createStaffSocket() {
  if (import.meta.env.DEV && isDevMockMode()) {
    return createMockStaffSocket();
  }

  let refreshAttempted = false;

  const socket = io(SOCKET_URL, {
    path: '/socket.io',
    auth: (cb) => {
      cb({ token: getAccessToken() || '' });
    },
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: 15,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
    randomizationFactor: 0.5,
  });

  activeStaffSockets.add(socket);

  const origDisconnect = socket.disconnect.bind(socket);
  socket.disconnect = () => {
    activeStaffSockets.delete(socket);
    if (socket.io?.opts) socket.io.opts.reconnection = false;
    return origDisconnect();
  };

  socket.on('connect', () => {
    refreshAttempted = false;
  });

  socket.on('connect_error', async (err) => {
    const msg = String(err?.message || '');

    if (msg === 'SESSION_REVOKED' || msg === 'SESSION_IDLE_EXPIRED' || !getAccessToken()) {
      socket.disconnect();
      return;
    }

    if ((msg === 'UNAUTHORIZED' || msg === 'AUTH_REQUIRED') && !refreshAttempted) {
      refreshAttempted = true;
      const refreshed = await performSilentRefresh();
      if (refreshed?.accessToken && socket.active && activeStaffSockets.has(socket)) {
        socket.connect();
      } else {
        socket.disconnect();
      }
    }
  });

  return socket;
}

/**
 * Create an authenticated guest Socket.IO connection using a fresh short-lived (60s),
 * single-use ticket issued by `POST /api/sessions/socket-ticket` (works across both
 * local Vite proxy and production Vercel -> Render cross-origin WebSocket connections).
 * Stops reconnecting cleanly if the session is closed or invalid.
 */
export function createGuestSocket() {
  const socket = io(SOCKET_URL, {
    path: '/socket.io',
    autoConnect: true,
    auth: (cb) => {
      fetchGuestSocketTicket()
        .then((ticket) => cb({ ticket }))
        .catch((err) => {
          if (err?.code === 'SESSION_CLOSED' || err?.code === 'SESSION_INVALID' || err?.status === 401) {
            socket.io.opts.reconnection = false;
            socket.disconnect();
          }
          cb({});
        });
    },
    reconnection: true,
    reconnectionAttempts: 10,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 15000,
    randomizationFactor: 0.5,
  });

  socket.on('connect_error', (err) => {
    const msg = String(err?.message || '');
    if (msg === 'SESSION_INVALID' || msg === 'AUTH_REQUIRED') {
      socket.io.opts.reconnection = false;
      socket.disconnect();
    }
  });

  return socket;
}
