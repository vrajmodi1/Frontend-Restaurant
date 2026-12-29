import { io } from 'socket.io-client';
import { getAccessToken, performSilentRefresh } from './api.js';
import { SOCKET_URL } from './config.js';

/**
 * Create an authenticated staff Socket.IO connection that:
 * - Always supplies the latest in-memory JWT access token on every reconnect.
 * - Attempts one silent JWT refresh on UNAUTHORIZED handshake failures
 *   (e.g., after the 15-minute access token expires) before reconnecting.
 * - Stops cleanly on revoked sessions or exhausted retry budget (no infinite loops).
 */
export function createStaffSocket() {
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

  socket.on('connect', () => {
    refreshAttempted = false;
  });

  socket.on('connect_error', async (err) => {
    const msg = String(err?.message || '');

    if (msg === 'SESSION_REVOKED') {
      socket.io.opts.reconnection = false;
      socket.disconnect();
      return;
    }

    if ((msg === 'UNAUTHORIZED' || msg === 'AUTH_REQUIRED') && !refreshAttempted) {
      refreshAttempted = true;
      const refreshed = await performSilentRefresh();
      if (refreshed?.accessToken && socket.active) {
        socket.connect();
      } else {
        socket.io.opts.reconnection = false;
        socket.disconnect();
      }
    }
  });

  return socket;
}

/**
 * Create an authenticated guest Socket.IO connection scoped to one table session.
 * Stops reconnecting cleanly if the server rejects the session token as invalid/closed.
 */
export function createGuestSocket(sessionToken) {
  const socket = io(SOCKET_URL, {
    path: '/socket.io',
    auth: { sessionToken },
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
