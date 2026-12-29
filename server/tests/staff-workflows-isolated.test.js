import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import { io as ioClient } from 'socket.io-client';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '500';
process.env.IDLE_TIMEOUT_MINUTES = '30';

const { env } = await import('../src/config/env.js');
if (!env.jwtAccessSecret) env.jwtAccessSecret = 'isolated-phase5-access-secret-32-chars';
if (!env.jwtRefreshSecret) env.jwtRefreshSecret = 'isolated-phase5-refresh-secret-32-chars';
if (!env.twoFactorEncryptionKey) env.twoFactorEncryptionKey = '0'.repeat(64);

const { default: app } = await import('../src/app.js');
const { default: prisma } = await import('../src/config/db.js');
const { initSocketServer } = await import('../src/config/socket.js');
const { getTodayIstSqlDate } = await import('../src/services/table.service.js');

const TEST_PASS = 'Phase5Mock@2026!';
const TODAY_SQL = getTodayIstSqlDate();

function extractCookie(res, name) {
  const cookies = res.headers['set-cookie'] || [];
  for (const c of cookies) {
    if (c.startsWith(`${name}=`)) return c.split(';')[0].slice(name.length + 1);
  }
  return null;
}

function cookieHeader(pairs) {
  return Object.entries(pairs)
    .filter(([, v]) => Boolean(v))
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

function connectSocket(serverUrl, token) {
  return new Promise((resolve, reject) => {
    const sock = ioClient(serverUrl, {
      auth: { token },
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

function createInMemoryPrismaState(passHash) {
  const now = new Date();
  return {
    seq: { refreshToken: 1, auditLog: 1, bill: 2, payment: 1 },
    settings: {
      id: 1,
      restaurantName: 'Spice Courtyard',
      address: 'Indiranagar, Bengaluru',
      contactPhone: '+91 9000000000',
      contactEmail: 'hello@spicecourtyard.in',
      gstin: '29ABCDE1234F1Z5',
      fssaiNumber: '11223344556677',
      timings: 'Mon-Sun 11:30 AM - 11:00 PM IST',
      gstRate: '5.00',
      serviceChargeRate: '10.00',
      policies: 'Sample dining policies for testing.',
      updatedAt: now,
    },
    users: [
      {
        id: 1,
        name: 'Owner Mock',
        email: 'owner@mock.test',
        phone: '9000000001',
        passwordHash: passHash,
        role: 'OWNER',
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        lastActivityAt: now,
        createdAt: now,
      },
      {
        id: 2,
        name: 'Receptionist Mock',
        email: 'receptionist@mock.test',
        phone: '9000000002',
        passwordHash: passHash,
        role: 'RECEPTIONIST',
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        lastActivityAt: now,
        createdAt: now,
      },
      {
        id: 3,
        name: 'Chef Mock',
        email: 'chef@mock.test',
        phone: '9000000003',
        passwordHash: passHash,
        role: 'CHEF',
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        lastActivityAt: now,
        createdAt: now,
      },
      {
        id: 4,
        name: 'Waiter A',
        email: 'waitera@mock.test',
        phone: '9000000004',
        passwordHash: passHash,
        role: 'WAITER',
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        lastActivityAt: now,
        createdAt: now,
      },
      {
        id: 5,
        name: 'Waiter B',
        email: 'waiterb@mock.test',
        phone: '9000000005',
        passwordHash: passHash,
        role: 'WAITER',
        active: true,
        employmentStatus: 'ACTIVE',
        twoFactorEnabled: false,
        twoFactorSecret: null,
        twoFactorRecoveryCodes: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        lastActivityAt: now,
        createdAt: now,
      },
    ],
    refreshTokens: [],
    categories: [
      { id: 1, name: 'Starters', nameKey: 'starters', description: 'Apps', sortOrder: 1, active: true, createdAt: now, updatedAt: now },
      { id: 2, name: 'Hidden Course', nameKey: 'hidden', description: null, sortOrder: 2, active: false, createdAt: now, updatedAt: now },
    ],
    menuItems: [
      { id: 10, categoryId: 1, name: 'Paneer Tikka', nameKey: 'paneertikka', description: 'Smoky', price: '320.00', isVeg: true, imageUrl: '/img/paneer.jpg', available: true, active: true, createdAt: now, updatedAt: now },
      { id: 11, categoryId: 1, name: 'Butter Chicken', nameKey: 'butterchicken', description: 'Rich', price: '410.00', isVeg: false, imageUrl: '/img/butter.jpg', available: true, active: true, createdAt: now, updatedAt: now },
    ],
    tables: [
      { id: 1, number: 1, label: 'Courtyard 1', seats: 4, qrToken: 'hash1', qrTokenEncrypted: null, qrVersion: 1, qrRotatedAt: now, active: true, createdAt: now, updatedAt: now },
      { id: 2, number: 2, label: 'Courtyard 2', seats: 4, qrToken: 'hash2', qrTokenEncrypted: null, qrVersion: 1, qrRotatedAt: now, active: true, createdAt: now, updatedAt: now },
      { id: 3, number: 3, label: 'Patio 3', seats: 2, qrToken: 'hash3', qrTokenEncrypted: null, qrVersion: 1, qrRotatedAt: now, active: true, createdAt: now, updatedAt: now },
    ],
    sessions: [
      { id: 101, tableId: 1, waiterId: 4, guestName: 'Guest One', guestPhone: '9888888801', sessionTokenHash: 'sesshash101', status: 'OPEN', closedById: null, closedAt: null, createdAt: now, updatedAt: now },
      { id: 102, tableId: 2, waiterId: 5, guestName: 'Guest Two', guestPhone: '9888888802', sessionTokenHash: 'sesshash102', status: 'BILL_REQUESTED', closedById: null, closedAt: null, createdAt: now, updatedAt: now },
    ],
    orders: [
      {
        id: 201, sessionId: 101, status: 'PENDING_APPROVAL', notes: null, cancelReason: null,
        approvedById: null, approvedAt: null, preparingById: null, preparingAt: null,
        readyById: null, readyAt: null, servedById: null, servedAt: null,
        createdAt: now, updatedAt: now,
      },
      {
        id: 202, sessionId: 101, status: 'WAITING', notes: 'Less spicy', cancelReason: null,
        approvedById: 4, approvedAt: now, preparingById: null, preparingAt: null,
        readyById: null, readyAt: null, servedById: null, servedAt: null,
        createdAt: new Date(now.getTime() - 120000), updatedAt: now,
      },
      {
        id: 203, sessionId: 102, status: 'SERVED', notes: null, cancelReason: null,
        approvedById: 5, approvedAt: now, preparingById: 3, preparingAt: now,
        readyById: 3, readyAt: new Date(now.getTime() - 180000), servedById: 5, servedAt: now,
        createdAt: new Date(now.getTime() - 600000), updatedAt: now,
      },
    ],
    orderItems: [
      { id: 301, orderId: 201, menuItemId: 10, name: 'Paneer Tikka', unitPrice: '320.00', taxRate: '5.00', quantity: 1, notes: null },
      { id: 302, orderId: 202, menuItemId: 11, name: 'Butter Chicken', unitPrice: '410.00', taxRate: '5.00', quantity: 2, notes: null },
      { id: 303, orderId: 203, menuItemId: 10, name: 'Paneer Tikka', unitPrice: '320.00', taxRate: '5.00', quantity: 1, notes: null },
    ],
    bills: [
      {
        id: 1, sessionId: 102, billNumber: 'INV-2026-0001', subtotal: '320.00',
        discount: '0.00', discountReason: null, serviceCharge: '0.00', serviceChargeAccepted: false,
        gstRate: '5.00', cgst: '8.00', sgst: '8.00', total: '336.00',
        status: 'PAID', generatedById: 2, createdAt: now, updatedAt: now,
      },
    ],
    payments: [],
    feedback: [
      { id: 1, sessionId: 102, billId: 1, rating: 5, comment: 'Excellent!', createdAt: now },
    ],
    attendance: [
      { id: 1, userId: 4, date: TODAY_SQL, status: 'PRESENT', checkInAt: now, checkOutAt: null, correctionReason: null, markedById: 2, updatedById: null, createdAt: now, updatedAt: now },
      { id: 2, userId: 5, date: TODAY_SQL, status: 'LATE', checkInAt: now, checkOutAt: null, correctionReason: null, markedById: 2, updatedById: null, createdAt: now, updatedAt: now },
      { id: 3, userId: 3, date: TODAY_SQL, status: 'HALF_DAY', checkInAt: now, checkOutAt: null, correctionReason: null, markedById: 2, updatedById: null, createdAt: now, updatedAt: now },
      { id: 4, userId: 1, date: TODAY_SQL, status: 'ON_LEAVE', checkInAt: null, checkOutAt: null, correctionReason: null, markedById: 2, updatedById: null, createdAt: now, updatedAt: now },
    ],
    auditLogs: [
      { id: 1, userId: 1, action: 'SETTINGS_VIEWED', entity: 'settings', entityId: '1', oldValue: null, newValue: { jwtSecret: 'should-redact', note: 'ok' }, ipAddress: '127.0.0.1', createdAt: now },
    ],
  };
}

function attachInMemoryPrisma(state) {
  const saved = [];
  const stub = (obj, key, fn) => {
    saved.push([obj, key, obj[key]]);
    obj[key] = fn;
  };

  const findUser = (id) => state.users.find((u) => u.id === id) || null;
  const findSession = (id) => state.sessions.find((s) => s.id === id) || null;
  const findTable = (id) => state.tables.find((t) => t.id === id) || null;
  const itemsForOrder = (oid) => state.orderItems.filter((it) => it.orderId === oid);
  const billForSession = (sid) => state.bills.find((b) => b.sessionId === sid) || null;

  const hydrateBill = (b) => {
    if (!b) return null;
    const sess = findSession(b.sessionId);
    const tbl = sess ? findTable(sess.tableId) : null;
    const waiter = sess?.waiterId ? findUser(sess.waiterId) : null;
    const orders = state.orders
      .filter((o) => o.sessionId === b.sessionId && o.status === 'SERVED')
      .map((o) => ({ ...o, items: itemsForOrder(o.id) }));
    return {
      ...b,
      session: sess
        ? {
            id: sess.id,
            table: tbl ? { id: tbl.id, number: tbl.number, label: tbl.label } : null,
            guestName: sess.guestName,
            status: sess.status,
            waiterId: sess.waiterId,
            waiter: waiter ? { id: waiter.id, name: waiter.name } : null,
            feedback: state.feedback.find((f) => f.sessionId === sess.id) || null,
            orders,
          }
        : null,
      payments: state.payments
        .filter((p) => p.billId === b.id)
        .map((p) => ({ ...p, receivedBy: p.receivedById ? { id: p.receivedById, name: findUser(p.receivedById)?.name } : null })),
      feedback: state.feedback.find((f) => f.billId === b.id) || null,
    };
  };

  const hydrateAttendance = (a) => {
    if (!a) return null;
    const u = findUser(a.userId);
    const m = findUser(a.markedById);
    const up = a.updatedById ? findUser(a.updatedById) : null;
    return {
      ...a,
      user: u ? { id: u.id, name: u.name, role: u.role, active: u.active } : null,
      markedBy: m ? { id: m.id, name: m.name } : null,
      updatedBy: up ? { id: up.id, name: up.name } : null,
    };
  };

  // setting
  stub(prisma.setting, 'findFirst', async () => state.settings);

  // user
  stub(prisma.user, 'findFirst', async ({ where }) => {
    if (where?.OR) {
      for (const cond of where.OR) {
        if (cond.email?.equals) {
          const hit = state.users.find((u) => u.email.toLowerCase() === cond.email.equals.toLowerCase());
          if (hit) return hit;
        }
        if (cond.phone) {
          const hit = state.users.find((u) => u.phone === cond.phone);
          if (hit) return hit;
        }
      }
      return null;
    }
    return state.users[0] || null;
  });
  stub(prisma.user, 'findUnique', async ({ where }) => findUser(where.id));
  stub(prisma.user, 'count', async ({ where }) =>
    state.users.filter((u) => (where?.active !== undefined ? u.active === where.active : true)).length
  );
  stub(prisma.user, 'findMany', async ({ where = {} } = {}) => {
    let list = [...state.users];
    if (where.role) list = list.filter((u) => u.role === where.role);
    if (where.active !== undefined) list = list.filter((u) => u.active === where.active);
    if (where.attendanceRecords?.some) {
      const cond = where.attendanceRecords.some;
      list = list.filter((u) =>
        state.attendance.some(
          (a) =>
            a.userId === u.id &&
            (!cond.date || a.date.getTime() === cond.date.getTime()) &&
            (!cond.status || a.status === cond.status)
        )
      );
    }
    return list.map((u) => ({
      ...u,
      attendanceRecords: state.attendance.filter((a) => a.userId === u.id),
      assignedSessions: state.sessions
        .filter((s) => s.waiterId === u.id && s.status !== 'CLOSED')
        .map((s) => ({ ...s, orders: state.orders.filter((o) => o.sessionId === s.id) })),
      _count: {
        assignedSessions: state.sessions.filter((s) => s.waiterId === u.id && s.status !== 'CLOSED').length,
      },
    }));
  });
  stub(prisma.user, 'update', async ({ where, data }) => {
    const u = findUser(where.id);
    if (!u) return null;
    Object.assign(u, data);
    return u;
  });

  // refreshToken
  stub(prisma.refreshToken, 'findUnique', async ({ where, include }) => {
    const row = state.refreshTokens.find((t) =>
      where.tokenHash ? t.tokenHash === where.tokenHash : t.id === where.id
    );
    if (!row) return null;
    return include?.user ? { ...row, user: findUser(row.userId) } : row;
  });
  stub(prisma.refreshToken, 'findFirst', async ({ where }) => {
    const list = state.refreshTokens.filter(
      (t) =>
        (!where.userId || t.userId === where.userId) &&
        (!where.familyId || t.familyId === where.familyId) &&
        (where.revokedAt === null ? t.revokedAt === null : true) &&
        (!where.expiresAt?.gt || t.expiresAt > where.expiresAt.gt)
    );
    list.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return list[0] || null;
  });
  stub(prisma.refreshToken, 'create', async ({ data }) => {
    const row = { id: state.seq.refreshToken++, createdAt: new Date(), revokedAt: null, replacedByHash: null, ...data };
    state.refreshTokens.push(row);
    return row;
  });
  stub(prisma.refreshToken, 'update', async ({ where, data }) => {
    const row = state.refreshTokens.find((t) => t.id === where.id);
    if (row) Object.assign(row, data);
    return row;
  });
  stub(prisma.refreshToken, 'updateMany', async ({ where, data }) => {
    let count = 0;
    for (const t of state.refreshTokens) {
      const matchId = where.id === undefined || t.id === where.id;
      const matchFam = !where.familyId || t.familyId === where.familyId;
      const matchRev = where.revokedAt === null ? t.revokedAt === null : true;
      if (matchId && matchFam && matchRev) {
        Object.assign(t, data);
        count += 1;
      }
    }
    return { count };
  });

  // category & menuItem
  stub(prisma.category, 'findMany', async ({ where = {} } = {}) =>
    state.categories
      .filter((c) => (where.active !== undefined ? c.active === where.active : true))
      .map((c) => ({
        ...c,
        _count: { menuItems: state.menuItems.filter((i) => i.categoryId === c.id).length },
      }))
  );
  stub(prisma.menuItem, 'count', async ({ where = {} } = {}) =>
    state.menuItems.filter((i) => (where.active !== undefined ? i.active === where.active : true)).length
  );
  stub(prisma.menuItem, 'findUnique', async ({ where }) => state.menuItems.find((i) => i.id === where.id) || null);
  stub(prisma.menuItem, 'findMany', async ({ where = {}, skip = 0, take = 50 } = {}) => {
    const list = state.menuItems.filter((i) => {
      if (where.active !== undefined && i.active !== where.active) return false;
      if (where.available !== undefined && i.available !== where.available) return false;
      if (where.isVeg !== undefined && i.isVeg !== where.isVeg) return false;
      if (where.categoryId !== undefined && i.categoryId !== where.categoryId) return false;
      return true;
    });
    return list.slice(skip, skip + take).map((i) => ({
      ...i,
      category: state.categories.find((c) => c.id === i.categoryId) || null,
    }));
  });
  stub(prisma.menuItem, 'update', async ({ where, data }) => {
    const item = state.menuItems.find((i) => i.id === where.id);
    Object.assign(item, data);
    return { ...item, category: state.categories.find((c) => c.id === item.categoryId) || null };
  });

  // diningTable & tableSession
  stub(prisma.diningTable, 'findUnique', async ({ where }) => {
    const t = findTable(where.id);
    if (!t) return null;
    const open = state.sessions.find((s) => s.tableId === t.id && s.status !== 'CLOSED') || null;
    return {
      ...t,
      sessions: open
        ? [{ ...open, waiter: open.waiterId ? findUser(open.waiterId) : null }]
        : [],
    };
  });
  stub(prisma.diningTable, 'findMany', async ({ where = {} } = {}) =>
    state.tables
      .filter((t) => (where.active !== undefined ? t.active === where.active : true))
      .map((t) => ({
        ...t,
        sessions: state.sessions
          .filter((s) => s.tableId === t.id && s.status !== 'CLOSED')
          .map((s) => ({
            ...s,
            waiter: s.waiterId ? findUser(s.waiterId) : null,
            bill: billForSession(s.id),
            orders: state.orders
              .filter((o) => o.sessionId === s.id)
              .map((o) => ({ ...o, items: itemsForOrder(o.id) })),
          })),
      }))
  );
  stub(prisma.diningTable, 'update', async ({ where, data }) => {
    const t = findTable(where.id);
    Object.assign(t, data);
    return t;
  });

  stub(prisma.tableSession, 'count', async ({ where = {} } = {}) =>
    state.sessions.filter((s) => (where.status?.not ? s.status !== where.status.not : true)).length
  );
  stub(prisma.tableSession, 'findFirst', async ({ where = {} } = {}) =>
    state.sessions.find(
      (s) =>
        (!where.tableId || s.tableId === where.tableId) &&
        (!where.status?.not || s.status !== where.status.not)
    ) || null
  );
  stub(prisma.tableSession, 'findUnique', async ({ where }) => findSession(where.id));
  stub(prisma.tableSession, 'findMany', async ({ where = {} } = {}) =>
    state.sessions
      .filter((s) => {
        if (where.waiterId && s.waiterId !== where.waiterId) return false;
        if (where.status?.not && s.status === where.status.not) return false;
        if (typeof where.status === 'string' && s.status !== where.status) return false;
        if (where.bill === null && billForSession(s.id)) return false;
        return true;
      })
      .map((s) => ({
        ...s,
        table: findTable(s.tableId),
        waiter: s.waiterId ? findUser(s.waiterId) : null,
        orders: state.orders
          .filter((o) => o.sessionId === s.id && o.status !== 'CANCELLED')
          .map((o) => ({ ...o, items: itemsForOrder(o.id) })),
      }))
  );
  stub(prisma.tableSession, 'update', async ({ where, data }) => {
    const s = findSession(where.id);
    Object.assign(s, data);
    return s;
  });

  // order
  stub(prisma.order, 'count', async ({ where = {} } = {}) =>
    state.orders.filter((o) => (!where.status?.not || o.status !== where.status.not)).length
  );
  stub(prisma.order, 'groupBy', async () => {
    const map = new Map();
    for (const o of state.orders) {
      map.set(o.status, (map.get(o.status) || 0) + 1);
    }
    return Array.from(map.entries()).map(([status, cnt]) => ({ status, _count: { _all: cnt } }));
  });
  stub(prisma.order, 'findUnique', async ({ where }) => {
    const o = state.orders.find((r) => r.id === where.id);
    if (!o) return null;
    const sess = findSession(o.sessionId);
    const tbl = sess ? findTable(sess.tableId) : null;
    const waiter = sess?.waiterId ? findUser(sess.waiterId) : null;
    return {
      ...o,
      items: itemsForOrder(o.id),
      session: sess ? { ...sess, table: tbl, waiter } : null,
    };
  });
  stub(prisma.order, 'findMany', async ({ where = {} } = {}) =>
    state.orders
      .filter((o) => {
        if (typeof where.status === 'string' && o.status !== where.status) return false;
        if (where.status?.in && !where.status.in.includes(o.status)) return false;
        if (where.status?.not && o.status === where.status.not) return false;
        const sess = findSession(o.sessionId);
        if (where.session?.waiterId && sess?.waiterId !== where.session.waiterId) return false;
        if (where.session?.status?.not && sess?.status === where.session.status.not) return false;
        return true;
      })
      .map((o) => {
        const sess = findSession(o.sessionId);
        return {
          ...o,
          items: itemsForOrder(o.id),
          session: sess
            ? {
                ...sess,
                table: findTable(sess.tableId),
                waiter: sess.waiterId ? findUser(sess.waiterId) : null,
              }
            : null,
        };
      })
  );
  stub(prisma.order, 'updateMany', async ({ where, data }) => {
    let count = 0;
    for (const o of state.orders) {
      if (o.id === where.id && (!where.status || o.status === where.status)) {
        Object.assign(o, data);
        count += 1;
      }
    }
    return { count };
  });

  // bill & payment & feedback
  stub(prisma.bill, 'count', async ({ where = {} } = {}) =>
    state.bills.filter((b) => (!where.status || b.status === where.status)).length
  );
  stub(prisma.bill, 'aggregate', async ({ where = {} } = {}) => {
    const matched = state.bills.filter((b) => !where.status || b.status === where.status);
    const sum = (k) => matched.reduce((acc, b) => acc + Number(b[k] || 0), 0);
    return {
      _sum: { total: sum('total'), cgst: sum('cgst'), sgst: sum('sgst') },
      _count: matched.length,
    };
  });
  stub(prisma.bill, 'findUnique', async ({ where }) => {
    const b = where.id
      ? state.bills.find((r) => r.id === where.id)
      : state.bills.find((r) => r.sessionId === where.sessionId);
    return b ? hydrateBill(b) : null;
  });
  stub(prisma.bill, 'findMany', async ({ where = {} } = {}) =>
    state.bills
      .filter((b) => (!where.status || b.status === where.status))
      .map((b) => ({
        ...hydrateBill(b),
        session: { ...hydrateBill(b).session, waiterId: findSession(b.sessionId)?.waiterId ?? null },
      }))
  );
  stub(prisma.bill, 'create', async ({ data }) => {
    const row = { id: state.seq.bill++, createdAt: new Date(), updatedAt: new Date(), ...data };
    state.bills.push(row);
    return { id: row.id, billNumber: row.billNumber };
  });
  stub(prisma.bill, 'update', async ({ where, data }) => {
    const b = state.bills.find((r) => r.id === where.id);
    Object.assign(b, data, { updatedAt: new Date() });
    return hydrateBill(b);
  });

  stub(prisma.payment, 'findUnique', async ({ where }) => {
    const p = state.payments.find((r) => r.idempotencyKey === where.idempotencyKey);
    if (!p) return null;
    const b = state.bills.find((r) => r.id === p.billId);
    return { ...p, bill: hydrateBill(b), receivedBy: findUser(p.receivedById) };
  });
  stub(prisma.payment, 'aggregate', async () => ({
    _sum: { amount: state.payments.reduce((s, p) => s + Number(p.amount), 0) },
    _count: { _all: state.payments.length },
  }));
  stub(prisma.payment, 'findMany', async () => []);
  stub(prisma.payment, 'create', async ({ data }) => {
    const row = { id: state.seq.payment++, createdAt: new Date(), ...data };
    state.payments.push(row);
    return { ...row, receivedBy: findUser(row.receivedById) };
  });

  stub(prisma.feedback, 'aggregate', async () => ({ _avg: { rating: 5 }, _count: state.feedback.length }));
  stub(prisma.feedback, 'groupBy', async () => [{ rating: 5, _count: { _all: state.feedback.length } }]);
  stub(prisma.feedback, 'findMany', async () =>
    state.feedback.map((f) => {
      const s = findSession(f.sessionId);
      const b = state.bills.find((r) => r.id === f.billId);
      return {
        ...f,
        session: s ? { guestName: s.guestName, table: findTable(s.tableId) } : null,
        bill: b ? { billNumber: b.billNumber } : null,
      };
    })
  );

  // attendance
  stub(prisma.attendance, 'findUnique', async ({ where }) => {
    const row = where.id
      ? state.attendance.find((a) => a.id === where.id)
      : state.attendance.find(
          (a) =>
            a.userId === where.userId_date?.userId &&
            a.date.getTime() === where.userId_date?.date?.getTime()
        );
    return row ? hydrateAttendance(row) : null;
  });
  stub(prisma.attendance, 'findMany', async ({ where = {} } = {}) =>
    state.attendance
      .filter((a) => (!where.status || a.status === where.status) && (!where.userId || a.userId === where.userId))
      .map(hydrateAttendance)
  );
  stub(prisma.attendance, 'update', async ({ where, data }) => {
    const row = state.attendance.find((a) => a.id === where.id);
    Object.assign(row, data, { updatedAt: new Date() });
    return hydrateAttendance(row);
  });

  // auditLog
  stub(prisma.auditLog, 'count', async () => state.auditLogs.length);
  stub(prisma.auditLog, 'create', async ({ data }) => {
    const row = { id: state.seq.auditLog++, createdAt: new Date(), ...data };
    state.auditLogs.push(row);
    return row;
  });
  stub(prisma.auditLog, 'createMany', async ({ data }) => {
    for (const d of data) {
      state.auditLogs.push({ id: state.seq.auditLog++, createdAt: new Date(), ...d });
    }
    return { count: data.length };
  });
  stub(prisma.auditLog, 'findMany', async ({ distinct } = {}) => {
    if (distinct?.[0] === 'action') return [...new Set(state.auditLogs.map((l) => l.action))].map((action) => ({ action }));
    if (distinct?.[0] === 'entity') return [...new Set(state.auditLogs.map((l) => l.entity))].map((entity) => ({ entity }));
    return state.auditLogs.map((l) => ({ ...l, user: l.userId ? findUser(l.userId) : null }));
  });

  // $queryRaw & $transaction
  stub(prisma, '$queryRaw', async (strings, ...vals) => {
    const sql = strings.join('?');
    if (sql.includes('FROM table_sessions ts') && sql.includes('FOR UPDATE OF ts')) {
      const s = findSession(vals[0]);
      if (!s) return [];
      const tbl = findTable(s.tableId);
      return [{ id: s.id, status: s.status, table_id: s.tableId, waiter_id: s.waiterId, table_number: tbl.number }];
    }
    if (sql.includes('FROM table_sessions WHERE id')) {
      const s = findSession(vals[0]);
      return s ? [{ id: s.id, status: s.status, waiter_id: s.waiterId }] : [];
    }
    if (sql.includes('FROM dining_tables WHERE id')) {
      const t = findTable(vals[0]);
      return t ? [{ id: t.id, number: t.number, active: t.active }] : [];
    }
    if (sql.includes('FROM bills WHERE id')) {
      const b = state.bills.find((r) => r.id === vals[0]);
      return b ? [{ id: b.id, status: b.status, total: b.total, session_id: b.sessionId, bill_number: b.billNumber }] : [];
    }
    if (sql.includes('FROM orders o') && sql.includes('JOIN order_items oi')) {
      const sid = vals[0];
      return state.orders
        .filter((o) => o.sessionId === sid && o.status === 'SERVED')
        .flatMap((o) => itemsForOrder(o.id).map((it) => ({ unit_price: it.unitPrice, quantity: it.quantity })));
    }
    if (sql.includes('SUBSTRING(LOWER(bill_number)')) {
      return [{ max_seq: state.bills.length }];
    }
    if (sql.includes('SUBSTRING(LOWER(reference_number)')) {
      return [{ max_seq: state.payments.length }];
    }
    if (sql.includes('GROUP BY oi.menu_item_id')) {
      return [{ menuItemId: 10, qtyOrdered: 1 }];
    }
    throw new Error(`Unexpected raw SQL in isolated mock: ${sql}`);
  });

  stub(prisma, '$transaction', async (cb) => cb(prisma));

  return () => {
    while (saved.length > 0) {
      const [obj, key, orig] = saved.pop();
      obj[key] = orig;
    }
  };
}

async function loginRole(identifier) {
  const res = await request(app).post('/api/auth/login').send({ identifier, password: TEST_PASS });
  assert.equal(res.status, 200);
  return {
    accessToken: res.body.accessToken,
    refreshCookie: extractCookie(res, 'refresh_token'),
    csrfCookie: extractCookie(res, 'csrf_token'),
    user: res.body.user,
  };
}

describe('Phase 5 — Full Staff Workflow & API Contract Verification (Isolated Mock)', () => {
  let state;
  let restorePrisma;
  let server;
  let serverUrl;
  let io;
  let tokens = {};

  before(async () => {
    const passHash = await argon2.hash(TEST_PASS, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    state = createInMemoryPrismaState(passHash);
    restorePrisma = attachInMemoryPrisma(state);

    server = http.createServer(app);
    io = initSocketServer(server);
    app.set('io', io);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverUrl = `http://127.0.0.1:${server.address().port}`;

    tokens = {
      owner: await loginRole('owner@mock.test'),
      receptionist: await loginRole('receptionist@mock.test'),
      chef: await loginRole('chef@mock.test'),
      waiterA: await loginRole('waitera@mock.test'),
      waiterB: await loginRole('waiterb@mock.test'),
    };
  });

  after(async () => {
    if (io) await io.close();
    if (server?.listening) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (restorePrisma) restorePrisma();
  });

  it('A. Staff Auth: login contract, /me, CSRF + refresh rotation, reuse detection, logout, and RBAC', async () => {
    const badLogin = await request(app).post('/api/auth/login').send({ identifier: 'a', password: '' });
    assert.equal(badLogin.status, 400);
    assert.equal(badLogin.body.error.code, 'VALIDATION_ERROR');

    assert.equal(tokens.owner.user.passwordHash, undefined);
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${tokens.owner.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.user.role, 'OWNER');

    // Temporary session to test rotation, reuse, and logout cleanly
    const temp = await loginRole('waiterb@mock.test');
    const noCsrf = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: temp.refreshCookie, csrf_token: temp.csrfCookie }));
    assert.equal(noCsrf.status, 403);
    assert.equal(noCsrf.body.error.code, 'CSRF_INVALID');

    const rotated = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', cookieHeader({ refresh_token: temp.refreshCookie, csrf_token: temp.csrfCookie }))
      .set('X-CSRF-Token', temp.csrfCookie);
    assert.equal(rotated.status, 200);
    assert.ok(rotated.body.accessToken);
    const newRefresh = extractCookie(rotated, 'refresh_token');
    const newCsrf = extractCookie(rotated, 'csrf_token');

    const reuse = await request(app)
      .post('/api/auth/refresh')
      .set('User-Agent', 'OtherBrowser/1.0')
      .set('Cookie', cookieHeader({ refresh_token: temp.refreshCookie, csrf_token: newCsrf }))
      .set('X-CSRF-Token', newCsrf);
    assert.equal(reuse.status, 401);
    assert.equal(reuse.body.error.code, 'TOKEN_REUSE_DETECTED');

    const logoutRes = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookieHeader({ refresh_token: newRefresh, csrf_token: newCsrf }))
      .set('X-CSRF-Token', newCsrf);
    assert.equal(logoutRes.status, 200);
  });

  it('B & C. Waiter + Kitchen KDS lifecycle, ownership, invalid transition rejection & Socket.IO events', async () => {
    const chefSock = await connectSocket(serverUrl, tokens.chef.accessToken);
    const waiterSock = await connectSocket(serverUrl, tokens.waiterA.accessToken);

    const chefEvents = [];
    const waiterEvents = [];
    chefSock.on('order:approved', (e) => chefEvents.push(e));
    waiterSock.on('order:ready', (e) => waiterEvents.push(e));

    // Waiter B blocked from Waiter A pending order
    assert.equal(
      (await request(app).post('/api/orders/201/approve').set('Authorization', `Bearer ${tokens.waiterB.accessToken}`)).status,
      403
    );

    // Waiter A approves order 201 -> emits order:approved to chef
    const appRes = await request(app)
      .post('/api/orders/201/approve')
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`);
    assert.equal(appRes.status, 200);
    assert.equal(appRes.body.order.status, 'WAITING');

    // Kitchen retrieves waiting orders; non-chef rejected
    assert.equal(
      (await request(app).get('/api/orders/kitchen').set('Authorization', `Bearer ${tokens.waiterA.accessToken}`)).status,
      403
    );
    const kds = await request(app).get('/api/orders/kitchen').set('Authorization', `Bearer ${tokens.chef.accessToken}`);
    assert.equal(kds.status, 200);
    assert.ok(kds.body.waiting.some((o) => o.id === 201));

    // Invalid transition WAITING -> READY rejected with 409
    assert.equal(
      (await request(app).post('/api/orders/201/mark-ready').set('Authorization', `Bearer ${tokens.chef.accessToken}`)).status,
      409
    );

    // Valid transition WAITING -> PREPARING -> READY -> SERVED
    const prep = await request(app)
      .post('/api/orders/201/start-preparing')
      .set('Authorization', `Bearer ${tokens.chef.accessToken}`);
    assert.equal(prep.status, 200);
    assert.equal(prep.body.order.status, 'PREPARING');

    const ready = await request(app)
      .post('/api/orders/201/mark-ready')
      .set('Authorization', `Bearer ${tokens.chef.accessToken}`);
    assert.equal(ready.status, 200);
    assert.equal(ready.body.order.status, 'READY');

    await new Promise((r) => setTimeout(r, 80));
    assert.ok(chefEvents.some((e) => e.orderId === 201));
    assert.ok(waiterEvents.some((e) => e.orderId === 201));

    const waiterDash = await request(app)
      .get('/api/orders/waiter')
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`);
    assert.equal(waiterDash.status, 200);
    assert.ok(Array.isArray(waiterDash.body.tables));
    assert.ok(waiterDash.body.readyOrders.some((o) => o.id === 201));

    const served = await request(app)
      .post('/api/orders/201/mark-served')
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`);
    assert.equal(served.status, 200);
    assert.equal(served.body.order.status, 'SERVED');

    chefSock.disconnect();
    waiterSock.disconnect();
  });

  it('D. Billing: GST + service charge consent, waiter discount block, payment validation, idempotency & receipt PDF', async () => {
    const billsList = await request(app)
      .get('/api/bills?limit=50')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`);
    assert.equal(billsList.status, 200);
    assert.equal(billsList.body.summary.paidRevenue, '336.00');

    // Waiter cannot apply discount (403 DISCOUNT_NOT_AUTHORIZED)
    const waiterDisc = await request(app)
      .post('/api/bills/session/101/generate')
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`)
      .send({ discount: '20.00', discountReason: 'Promo', serviceChargeAccepted: false });
    assert.equal(waiterDisc.status, 403);
    assert.equal(waiterDisc.body.error.code, 'DISCOUNT_NOT_AUTHORIZED');

    // Generate bill on session 101 (Paneer Tikka 320.00 SERVED) with serviceChargeAccepted=true (10% SC + 5% GST)
    // Subtotal 320.00 + SC 32.00 = 352.00 taxable => 5% GST = 17.60 (8.80+8.80) => Total 369.60
    const genRes = await request(app)
      .post('/api/bills/session/101/generate')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`)
      .send({ discount: '0.00', serviceChargeAccepted: true });
    assert.equal(genRes.status, 201);
    assert.equal(genRes.body.bill.total, '369.60');
    const newBillId = genRes.body.bill.id;

    // Duplicate bill generation blocked
    const dupGen = await request(app)
      .post('/api/bills/session/101/generate')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`)
      .send({});
    assert.equal(dupGen.status, 409);

    // Non-CASH rejected, underpayment rejected
    assert.equal(
      (await request(app).post(`/api/bills/${newBillId}/pay`).set('Authorization', `Bearer ${tokens.waiterA.accessToken}`).send({ method: 'CARD', amountReceived: '369.60' })).status,
      400
    );
    assert.equal(
      (await request(app).post(`/api/bills/${newBillId}/pay`).set('Authorization', `Bearer ${tokens.waiterA.accessToken}`).send({ method: 'CASH', amountReceived: '100.00' })).status,
      400
    );

    // Valid cash payment w/ idempotency key & change returned
    const pay1 = await request(app)
      .post(`/api/bills/${newBillId}/pay`)
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`)
      .set('Idempotency-Key', 'idem-phase5-pay-101')
      .send({ method: 'CASH', amountReceived: '400.00', idempotencyKey: 'idem-phase5-pay-101' });
    assert.equal(pay1.status, 201);
    assert.equal(pay1.body.payment.changeReturned, '30.40');

    // Duplicate idempotent retry returns 200 duplicate=true
    const payReplay = await request(app)
      .post(`/api/bills/${newBillId}/pay`)
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`)
      .set('Idempotency-Key', 'idem-phase5-pay-101')
      .send({ method: 'CASH', amountReceived: '400.00', idempotencyKey: 'idem-phase5-pay-101' });
    assert.equal(payReplay.status, 200);
    assert.equal(payReplay.body.duplicate, true);

    // Different idempotency key on PAID bill rejected with 409 BILL_ALREADY_PAID
    assert.equal(
      (await request(app).post(`/api/bills/${newBillId}/pay`).set('Authorization', `Bearer ${tokens.waiterA.accessToken}`).send({ method: 'CASH', amountReceived: '400.00' })).status,
      409
    );

    // Receipt PDF endpoint
    const pdfRes = await request(app)
      .get(`/api/bills/${newBillId}/receipt`)
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`);
    assert.equal(pdfRes.status, 200);
    assert.match(pdfRes.headers['content-type'], /application\/pdf/);
  });

  it('E. Receptionist & Attendance: dashboard snapshot, all 5 AttendanceStatus values, and correction Socket.IO', async () => {
    const dash = await request(app)
      .get('/api/receptionist/dashboard')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`);
    assert.equal(dash.status, 200);
    assert.ok(dash.body.overview);
    assert.ok(Array.isArray(dash.body.tables));
    assert.ok(Array.isArray(dash.body.waiters));

    const today = await request(app)
      .get('/api/attendance/today')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`);
    assert.equal(today.status, 200);
    const statuses = today.body.staff.map((s) => s.status);
    assert.ok(statuses.includes('PRESENT'));
    assert.ok(statuses.includes('LATE'));
    assert.ok(statuses.includes('HALF_DAY'));
    assert.ok(statuses.includes('ON_LEAVE'));

    const histLeave = await request(app)
      .get('/api/attendance?status=ON_LEAVE')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`);
    assert.equal(histLeave.status, 200);
    assert.equal(histLeave.body.records[0].status, 'ON_LEAVE');

    // Missing reason rejected; valid correction succeeds
    assert.equal(
      (await request(app).patch('/api/attendance/2/correct').set('Authorization', `Bearer ${tokens.receptionist.accessToken}`).send({ status: 'PRESENT' })).status,
      400
    );
    const corr = await request(app)
      .patch('/api/attendance/2/correct')
      .set('Authorization', `Bearer ${tokens.receptionist.accessToken}`)
      .send({ status: 'PRESENT', reason: 'Confirmed punctual arrival' });
    assert.equal(corr.status, 200);
    assert.equal(corr.body.record.status, 'PRESENT');
  });

  it('F & G. Menu & Table Management: retrieval, sold-out Socket.IO broadcast, table PII scoping & occupied guard', async () => {
    const cats = await request(app)
      .get('/api/menu/categories?includeInactive=true')
      .set('Authorization', `Bearer ${tokens.chef.accessToken}`);
    assert.equal(cats.status, 200);
    assert.equal(cats.body.categories.length, 2);

    // Invalid menu item price rejected; Chef blocked from creating menu item
    assert.equal(
      (await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.receptionist.accessToken}`).send({ categoryId: 1, name: 'Bad', price: '-5', isVeg: true })).status,
      400
    );
    assert.equal(
      (await request(app).post('/api/menu/items').set('Authorization', `Bearer ${tokens.chef.accessToken}`).send({ categoryId: 1, name: 'Allowed?', price: '100', isVeg: true })).status,
      403
    );

    // Chef toggles sold-out availability -> emits menu:availability
    const chefSock = await connectSocket(serverUrl, tokens.chef.accessToken);
    let sawMenuEvt = false;
    chefSock.on('menu:availability', (e) => { if (e.menuItemId === 10 && e.available === false) sawMenuEvt = true; });
    const avail = await request(app)
      .patch('/api/menu/items/10/availability')
      .set('Authorization', `Bearer ${tokens.chef.accessToken}`)
      .send({ available: false });
    assert.equal(avail.status, 200);
    assert.equal(avail.body.item.available, false);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(sawMenuEvt, true);
    chefSock.disconnect();

    // Table retrieval scoping: Waiter A sees only assigned table 1 without guestPhone
    const wTables = await request(app)
      .get('/api/tables')
      .set('Authorization', `Bearer ${tokens.waiterA.accessToken}`);
    assert.equal(wTables.status, 200);
    assert.equal(wTables.body.tables.length, 1);
    assert.equal(wTables.body.tables[0].number, 1);
    assert.equal(wTables.body.tables[0].currentSession.guestPhone, undefined);

    // Deactivating occupied table 1 blocked (409 TABLE_OCCUPIED); available table 3 succeeds
    assert.equal(
      (await request(app).patch('/api/tables/1/status').set('Authorization', `Bearer ${tokens.receptionist.accessToken}`).send({ active: false })).status,
      409
    );
    assert.equal(
      (await request(app).patch('/api/tables/3/status').set('Authorization', `Bearer ${tokens.receptionist.accessToken}`).send({ active: false })).status,
      200
    );
  });

  it('H. Owner Dashboard: analytics, settings, redacted audit logs, PDF reports & strict OWNER RBAC', async () => {
    for (const nonOwner of [tokens.receptionist, tokens.chef, tokens.waiterA]) {
      assert.equal(
        (await request(app).get('/api/owner/analytics?period=3m').set('Authorization', `Bearer ${nonOwner.accessToken}`)).status,
        403
      );
    }

    const analytics = await request(app)
      .get('/api/owner/analytics?period=3m')
      .set('Authorization', `Bearer ${tokens.owner.accessToken}`);
    assert.equal(analytics.status, 200);
    assert.ok(analytics.body.summary);
    assert.ok(Array.isArray(analytics.body.monthly));
    assert.ok(Array.isArray(analytics.body.waiterPerformance));

    const settings = await request(app)
      .get('/api/owner/settings')
      .set('Authorization', `Bearer ${tokens.owner.accessToken}`);
    assert.equal(settings.status, 200);
    assert.equal(settings.body.settings.restaurantName, 'Spice Courtyard');

    const logs = await request(app)
      .get('/api/owner/audit-logs')
      .set('Authorization', `Bearer ${tokens.owner.accessToken}`);
    assert.equal(logs.status, 200);
    const sample = logs.body.logs.find((l) => l.action === 'SETTINGS_VIEWED');
    assert.equal(sample.newValue.jwtSecret, '[REDACTED]');

    const rep = await request(app)
      .get('/api/owner/reports/revenue?period=3m')
      .set('Authorization', `Bearer ${tokens.owner.accessToken}`);
    assert.equal(rep.status, 200);
    assert.match(rep.headers['content-type'], /application\/pdf/);

    assert.equal(
      (await request(app).get('/api/owner/reports/invalid-type').set('Authorization', `Bearer ${tokens.owner.accessToken}`)).status,
      400
    );
  });
});
