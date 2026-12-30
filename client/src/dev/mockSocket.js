import { isDevMockMode } from './mockConfig.js';

/**
 * In-memory Socket.IO stub used strictly in local dev mock mode so Staff Portal
 * components receive a clean `connect` event without opening network sockets
 * to localhost:5000 or production Render.
 */
export function createMockStaffSocket() {
  if (!isDevMockMode()) {
    throw new Error('Mock socket cannot be initialized outside local dev mock mode.');
  }

  const listeners = new Map();
  let connected = false;
  let disconnected = false;

  const socket = {
    active: true,
    io: { opts: { reconnection: false } },
    on(event, handler) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(handler);
      if (event === 'connect' && connected && !disconnected) {
        Promise.resolve().then(() => handler());
      }
      return socket;
    },
    off(event, handler) {
      if (!event) {
        listeners.clear();
        return socket;
      }
      if (!handler) {
        listeners.delete(event);
      } else {
        listeners.get(event)?.delete(handler);
      }
      return socket;
    },
    emit(event, ...args) {
      const set = listeners.get(event);
      if (!set) return socket;
      for (const fn of [...set]) {
        try {
          fn(...args);
        } catch {
          // ignore listener error in mock stub
        }
      }
      return socket;
    },
    connect() {
      if (disconnected) return socket;
      connected = true;
      socket.active = true;
      socket.emit('connect');
      return socket;
    },
    disconnect() {
      if (disconnected) return socket;
      disconnected = true;
      connected = false;
      socket.active = false;
      socket.emit('disconnect', 'io client disconnect');
      listeners.clear();
      return socket;
    },
  };

  setTimeout(() => {
    if (!disconnected) {
      connected = true;
      socket.emit('connect');
    }
  }, 40);

  return socket;
}
