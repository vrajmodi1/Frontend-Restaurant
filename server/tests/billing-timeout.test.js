import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';

const { Prisma } = await import('../generated/postgresql/index.js');
const { default: prisma } = await import('../src/config/db.js');
const { errorHandler } = await import('../src/middleware/errorHandler.js');
const { generateBillForSession } = await import('../src/services/billing.service.js');

function createResMock() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

function makeInMemoryDb() {
  return {
    settings: { gstRate: '5.00', serviceChargeRate: '10.00' },
    sessions: new Map(),
    servedItems: new Map(), // sessionId -> [{ unit_price, quantity }]
    bills: new Map(), // billId -> bill row
    billsBySession: new Map(), // sessionId -> billId
    audits: [],
    locks: new Map(),
    nextBillId: 1,
    settingsCallsOutsideTx: 0,
    hydrateCallsOutsideTx: 0,
    txOptionsSeen: [],
    billFindManyCalled: false,
    billCreateIncludedRelations: false,
    forceP2028OnCreate: false,
    forceBillNumberConflictOnce: false,
    createAttempts: 0,
  };
}

function attachMock(state) {
  const origSettingFindFirst = prisma.setting.findFirst;
  const origBillFindUnique = prisma.bill.findUnique;
  const origTx = prisma.$transaction;

  prisma.setting.findFirst = async () => {
    state.settingsCallsOutsideTx += 1;
    return state.settings;
  };

  prisma.bill.findUnique = async ({ where, include }) => {
    const bill = state.bills.get(where.id);
    if (!bill) return null;
    if (include) state.hydrateCallsOutsideTx += 1;
    const sess = state.sessions.get(bill.sessionId);
    const items = (state.servedItems.get(bill.sessionId) || []).map((it, idx) => ({
      id: idx + 1,
      name: `Item ${idx + 1}`,
      unitPrice: it.unit_price,
      taxRate: bill.gstRate,
      quantity: it.quantity,
      notes: null,
    }));
    return {
      ...bill,
      session: {
        id: sess.id,
        table: { id: sess.tableId, number: sess.tableNumber, label: `T${sess.tableNumber}` },
        guestName: sess.guestName,
        status: sess.status,
        waiterId: sess.waiterId,
        waiter: { id: sess.waiterId, name: 'Waiter A' },
        feedback: null,
        orders: [{ id: 1, status: 'SERVED', items }],
      },
      payments: [],
      feedback: null,
    };
  };

  prisma.$transaction = async (cb, opts) => {
    state.txOptionsSeen.push(opts);
    const releases = [];
    const tx = {
      $queryRaw: async (strings, ...vals) => {
        const sql = strings.join('?');
        if (sql.includes('FROM table_sessions') && sql.includes('FOR UPDATE OF ts')) {
          const sid = vals[0];
          const prev = state.locks.get(sid) || Promise.resolve();
          let release;
          const next = new Promise((r) => { release = r; });
          state.locks.set(sid, prev.then(() => next));
          await prev;
          releases.push(release);

          const sess = state.sessions.get(sid);
          if (!sess) return [];
          return [
            {
              id: sess.id,
              status: sess.status,
              table_id: sess.tableId,
              waiter_id: sess.waiterId,
              table_number: sess.tableNumber,
            },
          ];
        }
        if (sql.includes('FROM orders o') && sql.includes('JOIN order_items oi')) {
          const sid = vals[0];
          return state.servedItems.get(sid) || [];
        }
        if (sql.includes('SUBSTRING(LOWER(bill_number)')) {
          let max = 0;
          for (const b of state.bills.values()) {
            const m = b.billNumber.match(/^INV-\d{4}-(\d+)$/i);
            if (m) max = Math.max(max, Number(m[1]));
          }
          return [{ max_seq: max }];
        }
        throw new Error(`Unexpected raw SQL: ${sql}`);
      },
      bill: {
        findUnique: async ({ where }) => {
          const bid = state.billsBySession.get(where.sessionId);
          return bid ? state.bills.get(bid) : null;
        },
        findMany: async () => {
          state.billFindManyCalled = true;
          throw new Error('tx.bill.findMany must NOT be used to generate bill numbers');
        },
        create: async ({ data, include }) => {
          state.createAttempts += 1;
          if (include) state.billCreateIncludedRelations = true;
          if (state.forceP2028OnCreate) {
            throw new Prisma.PrismaClientKnownRequestError(
              'Transaction already closed: timeout exceeded.',
              { code: 'P2028', clientVersion: '6.19.3' }
            );
          }
          if (state.forceBillNumberConflictOnce) {
            state.forceBillNumberConflictOnce = false;
            throw new Prisma.PrismaClientKnownRequestError(
              'Unique constraint failed on bill_number',
              { code: 'P2002', clientVersion: '6.19.3', meta: { target: ['bill_number'] } }
            );
          }
          const id = state.nextBillId++;
          const row = { id, ...data, createdAt: new Date(), updatedAt: new Date() };
          state.bills.set(id, row);
          state.billsBySession.set(data.sessionId, id);
          return { id: row.id, billNumber: row.billNumber };
        },
      },
      tableSession: {
        update: async ({ where, data }) => {
          const sess = state.sessions.get(where.id);
          state.sessions.set(where.id, { ...sess, ...data });
        },
      },
      auditLog: {
        createMany: async ({ data }) => {
          state.audits.push(...data);
          return { count: data.length };
        },
      },
    };

    try {
      return await cb(tx);
    } finally {
      for (const rel of releases) rel();
    }
  };

  return () => {
    prisma.setting.findFirst = origSettingFindFirst;
    prisma.bill.findUnique = origBillFindUnique;
    prisma.$transaction = origTx;
  };
}

const owner = { id: 1, role: 'OWNER', name: 'Owner' };

describe('Bill Generation Transaction Optimization & P2028 Handling (Isolated Mock)', () => {
  it('generates a bill with minimal in-tx queries, batched audits, post-commit hydration, and exact paise math', async () => {
    const state = makeInMemoryDb();
    state.sessions.set(10, { id: 10, tableId: 1, tableNumber: 4, waiterId: 4, guestName: 'Asha', status: 'OPEN' });
    state.servedItems.set(10, [
      { unit_price: '250.00', quantity: 2 },
      { unit_price: '100.00', quantity: 1 },
    ]);
    const restore = attachMock(state);
    try {
      const bill = await generateBillForSession(
        10,
        { discount: '50.00', discountReason: 'Loyalty promo', serviceChargeAccepted: false },
        { actor: owner, ipAddress: '127.0.0.1', io: null }
      );

      assert.equal(bill.subtotal, '600.00');
      assert.equal(bill.discount, '50.00');
      assert.equal(bill.serviceCharge, '0.00');
      assert.equal(bill.cgst, '13.75');
      assert.equal(bill.sgst, '13.75');
      assert.equal(bill.total, '577.50');
      assert.equal(bill.status, 'PENDING');
      assert.equal(state.sessions.get(10).status, 'BILL_REQUESTED');

      // Optimization invariants
      assert.equal(state.settingsCallsOutsideTx, 1, 'Settings must be read outside transaction');
      assert.equal(state.hydrateCallsOutsideTx, 1, 'BILL_INCLUDE hydration must happen after commit');
      assert.equal(state.billCreateIncludedRelations, false, 'tx.bill.create must not run nested includes');
      assert.equal(state.billFindManyCalled, false, 'Bill numbering must not scan all rows');
      assert.deepEqual(state.txOptionsSeen[0], { maxWait: 5000, timeout: 10000 });
      assert.equal(state.audits.length, 2, 'BILL_GENERATED and DISCOUNT_APPLIED batched into one createMany');
    } finally {
      restore();
    }
  });

  it('handles P2028 transaction timeout without retrying and errorHandler returns HTTP 503 TRANSACTION_TIMEOUT', async () => {
    const state = makeInMemoryDb();
    state.sessions.set(11, { id: 11, tableId: 2, tableNumber: 5, waiterId: 4, guestName: 'Ravi', status: 'OPEN' });
    state.servedItems.set(11, [{ unit_price: '200.00', quantity: 1 }]);
    state.forceP2028OnCreate = true;
    const restore = attachMock(state);
    try {
      let caught = null;
      try {
        await generateBillForSession(
          11,
          { discount: '0.00', serviceChargeAccepted: false },
          { actor: owner, ipAddress: '127.0.0.1', io: null }
        );
      } catch (err) {
        caught = err;
      }

      assert.ok(caught, 'Expected P2028 error');
      assert.equal(caught.code, 'P2028');
      assert.equal(state.createAttempts, 1, 'Must NOT retry P2028 blindly');

      const res = createResMock();
      errorHandler(caught, {}, res, () => {});
      assert.equal(res.statusCode, 503, 'P2028 must return 503 Service Unavailable, never 400');
      assert.equal(res.body.error.code, 'TRANSACTION_TIMEOUT');
    } finally {
      restore();
    }
  });

  it('serializes concurrent bill-generation requests for the same session with zero duplicates', async () => {
    const state = makeInMemoryDb();
    state.sessions.set(12, { id: 12, tableId: 3, tableNumber: 6, waiterId: 4, guestName: 'Meera', status: 'OPEN' });
    state.servedItems.set(12, [{ unit_price: '300.00', quantity: 1 }]);
    const restore = attachMock(state);
    try {
      const results = await Promise.allSettled([
        generateBillForSession(12, { discount: '0.00', serviceChargeAccepted: false }, { actor: owner, ipAddress: '127.0.0.1', io: null }),
        generateBillForSession(12, { discount: '0.00', serviceChargeAccepted: false }, { actor: owner, ipAddress: '127.0.0.1', io: null }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      assert.equal(fulfilled.length, 1, 'Exactly one request must create a bill');
      assert.equal(rejected.length, 1, 'Second concurrent request must be rejected');
      assert.equal(rejected[0].reason.statusCode, 409);
      assert.equal(rejected[0].reason.code, 'BILL_ALREADY_EXISTS');
      assert.equal(state.bills.size, 1);
    } finally {
      restore();
    }
  });

  it('retries cleanly on bill_number P2002 collision and allocates unique sequential bill number', async () => {
    const state = makeInMemoryDb();
    state.sessions.set(13, { id: 13, tableId: 4, tableNumber: 7, waiterId: 4, guestName: 'Kabir', status: 'OPEN' });
    state.servedItems.set(13, [{ unit_price: '150.00', quantity: 2 }]);
    state.forceBillNumberConflictOnce = true;
    const restore = attachMock(state);
    try {
      const bill = await generateBillForSession(
        13,
        { discount: '0.00', serviceChargeAccepted: false },
        { actor: owner, ipAddress: '127.0.0.1', io: null }
      );
      assert.equal(state.createAttempts, 2);
      assert.equal(bill.total, '315.00');
      assert.equal(state.bills.size, 1);
    } finally {
      restore();
    }
  });
});
