import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { io as ioClient } from 'socket.io-client';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.IDLE_TIMEOUT_MINUTES = '30';

const { env } = await import('../src/config/env.js');
if (!env.jwtAccessSecret) {
  env.jwtAccessSecret = 'isolated-socket-auth-test-secret-32-chars';
}

const { default: prisma } = await import('../src/config/db.js');
const { initSocketServer } = await import('../src/config/socket.js');
const { sha256Hex } = await import('../src/utils/crypto.js');
const {
  getIdleTimeoutMs,
  isSessionIdleExpired,
  signAccessToken,
} = await import('../src/utils/tokens.js');

function connectSocket(serverUrl, auth) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(serverUrl, {
      auth,
      reconnection: false,
      transports: ['websocket'],
      timeout: 3000,
    });
    sock.once('connect', () => resolve(sock));
    sock.once('connect_error', (err) => {
      sock.disconnect();
      reject(err);
    });
  });
}

describe('Phase 3.1 — Socket.IO Staff Idle-Timeout & Auth Hardening (Isolated Mock)', () => {
  const idleMs = getIdleTimeoutMs();
  let server;
  let serverUrl;
  let io;

  const state = {
    users: new Map(),
    refreshTokensByFamily: new Map(),
    guestSessionsByHash: new Map(),
    writeCalls: 0,
    findFirstCalls: [],
  };

  let origUserFindUnique;
  let origUserUpdate;
  let origRefreshFindFirst;
  let origRefreshUpdate;
  let origRefreshUpdateMany;
  let origTableSessionFindUnique;

  before(async () => {
    origUserFindUnique = prisma.user.findUnique;
    origUserUpdate = prisma.user.update;
    origRefreshFindFirst = prisma.refreshToken.findFirst;
    origRefreshUpdate = prisma.refreshToken.update;
    origRefreshUpdateMany = prisma.refreshToken.updateMany;
    origTableSessionFindUnique = prisma.tableSession.findUnique;

    prisma.user.findUnique = async ({ where }) => state.users.get(where.id) || null;
    prisma.user.update = async () => {
      state.writeCalls += 1;
      throw new Error('Unexpected prisma.user.update during Socket.IO handshake');
    };
    prisma.refreshToken.findFirst = async (args) => {
      state.findFirstCalls.push(args);
      const token = state.refreshTokensByFamily.get(args.where.familyId) || null;
      if (!token) return null;
      if (token.userId !== args.where.userId) return null;
      if (args.where.revokedAt === null && token.revokedAt !== null) return null;
      if (args.where.expiresAt?.gt && token.expiresAt <= args.where.expiresAt.gt) return null;
      return token;
    };
    prisma.refreshToken.update = async () => {
      state.writeCalls += 1;
      throw new Error('Unexpected prisma.refreshToken.update during Socket.IO handshake');
    };
    prisma.refreshToken.updateMany = async () => {
      state.writeCalls += 1;
      throw new Error('Unexpected prisma.refreshToken.updateMany during Socket.IO handshake');
    };
    prisma.tableSession.findUnique = async ({ where }) =>
      state.guestSessionsByHash.get(where.sessionTokenHash) || null;

    server = http.createServer();
    io = initSocketServer(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverUrl = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    prisma.user.findUnique = origUserFindUnique;
    prisma.user.update = origUserUpdate;
    prisma.refreshToken.findFirst = origRefreshFindFirst;
    prisma.refreshToken.update = origRefreshUpdate;
    prisma.refreshToken.updateMany = origRefreshUpdateMany;
    prisma.tableSession.findUnique = origTableSessionFindUnique;

    if (io) await io.close();
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('1. isSessionIdleExpired matches REST strict > IDLE_TIMEOUT_MS boundary semantics', () => {
    assert.equal(idleMs, 30 * 60 * 1000);
    const now = Date.now();
    assert.equal(isSessionIdleExpired(new Date(now - idleMs + 1), now), false);
    assert.equal(isSessionIdleExpired(new Date(now - idleMs), now), false);
    assert.equal(isSessionIdleExpired(new Date(now - idleMs - 1), now), true);
    assert.equal(isSessionIdleExpired(null, now), true);
    assert.equal(isSessionIdleExpired('invalid-date', now), true);
  });

  it('2. Active staff session connects and does not mutate DB activity timestamps', async () => {
    const writesBefore = state.writeCalls;
    state.users.set(101, {
      id: 101,
      name: 'Active Waiter',
      role: 'WAITER',
      active: true,
      employmentStatus: 'ACTIVE',
      lockedUntil: null,
    });
    state.refreshTokensByFamily.set('fam-active', {
      id: 1,
      userId: 101,
      familyId: 'fam-active',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastActivityAt: new Date(Date.now() - 5 * 1000),
    });

    const token = signAccessToken({ id: 101, role: 'WAITER' }, 'fam-active');
    const sock = await connectSocket(serverUrl, { token });
    assert.equal(sock.connected, true);
    sock.disconnect();
    assert.equal(state.writeCalls, writesBefore);

    const lastQuery = state.findFirstCalls.at(-1);
    assert.deepEqual(lastQuery.orderBy, { lastActivityAt: 'desc' });
  });

  it('3. Staff session just below the 30-minute idle timeout connects cleanly', async () => {
    state.users.set(102, {
      id: 102,
      name: 'Near-Timeout Chef',
      role: 'CHEF',
      active: true,
      employmentStatus: 'ACTIVE',
      lockedUntil: null,
    });
    state.refreshTokensByFamily.set('fam-near-timeout', {
      id: 2,
      userId: 102,
      familyId: 'fam-near-timeout',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastActivityAt: new Date(Date.now() - (idleMs - 5000)),
    });

    const token = signAccessToken({ id: 102, role: 'CHEF' }, 'fam-near-timeout');
    const sock = await connectSocket(serverUrl, { token });
    assert.equal(sock.connected, true);
    sock.disconnect();
  });

  it('4. Staff session beyond the 30-minute idle timeout is rejected cleanly with SESSION_IDLE_EXPIRED and zero DB writes', async () => {
    const writesBefore = state.writeCalls;
    state.users.set(103, {
      id: 103,
      name: 'Idle Receptionist',
      role: 'RECEPTIONIST',
      active: true,
      employmentStatus: 'ACTIVE',
      lockedUntil: null,
    });
    state.refreshTokensByFamily.set('fam-idle-expired', {
      id: 3,
      userId: 103,
      familyId: 'fam-idle-expired',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastActivityAt: new Date(Date.now() - (idleMs + 1000)),
    });

    const token = signAccessToken({ id: 103, role: 'RECEPTIONIST' }, 'fam-idle-expired');
    await assert.rejects(
      () => connectSocket(serverUrl, { token }),
      (err) => err.message === 'SESSION_IDLE_EXPIRED'
    );
    assert.equal(state.writeCalls, writesBefore);
  });

  it('5. Revoked staff session is rejected with SESSION_REVOKED', async () => {
    state.users.set(104, {
      id: 104,
      name: 'Revoked Owner',
      role: 'OWNER',
      active: true,
      employmentStatus: 'ACTIVE',
      lockedUntil: null,
    });
    state.refreshTokensByFamily.set('fam-revoked', {
      id: 4,
      userId: 104,
      familyId: 'fam-revoked',
      revokedAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      lastActivityAt: new Date(Date.now() - 1000),
    });

    const token = signAccessToken({ id: 104, role: 'OWNER' }, 'fam-revoked');
    await assert.rejects(
      () => connectSocket(serverUrl, { token }),
      (err) => err.message === 'SESSION_REVOKED'
    );
  });

  it('6. Inactive, suspended, and locked staff accounts are rejected with UNAUTHORIZED', async () => {
    state.users.set(105, {
      id: 105,
      name: 'Inactive Staff',
      role: 'WAITER',
      active: false,
      employmentStatus: 'ACTIVE',
      lockedUntil: null,
    });
    state.users.set(106, {
      id: 106,
      name: 'Suspended Staff',
      role: 'WAITER',
      active: true,
      employmentStatus: 'SUSPENDED',
      lockedUntil: null,
    });
    state.users.set(107, {
      id: 107,
      name: 'Locked Staff',
      role: 'WAITER',
      active: true,
      employmentStatus: 'ACTIVE',
      lockedUntil: new Date(Date.now() + 10 * 60 * 1000),
    });

    for (const userId of [105, 106, 107]) {
      const token = signAccessToken({ id: userId, role: 'WAITER' }, `fam-user-${userId}`);
      await assert.rejects(
        () => connectSocket(serverUrl, { token }),
        (err) => err.message === 'UNAUTHORIZED'
      );
    }
  });

  it('7. Guest socket behavior remains unchanged (active connects, closed rejected, empty auth rejected)', async () => {
    const rawGuestToken = 'guest-session-valid-token-123';
    state.guestSessionsByHash.set(sha256Hex(rawGuestToken), {
      id: 501,
      tableId: 4,
      status: 'OPEN',
    });

    const rawClosedToken = 'guest-session-closed-token-456';
    state.guestSessionsByHash.set(sha256Hex(rawClosedToken), {
      id: 502,
      tableId: 5,
      status: 'CLOSED',
    });

    const guestSock = await connectSocket(serverUrl, { sessionToken: rawGuestToken });
    assert.equal(guestSock.connected, true);
    guestSock.disconnect();

    await assert.rejects(
      () => connectSocket(serverUrl, { sessionToken: rawClosedToken }),
      (err) => err.message === 'SESSION_INVALID'
    );

    await assert.rejects(
      () => connectSocket(serverUrl, {}),
      (err) => err.message === 'AUTH_REQUIRED'
    );
  });
});
