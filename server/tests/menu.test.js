import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import argon2 from 'argon2';
import request from 'supertest';

process.env.NODE_ENV = 'test';
process.env.COOKIE_SECURE = 'false';
process.env.LOGIN_RATE_LIMIT_MAX = '200';

const { default: app } = await import('../src/app.js');
const { default: prisma, disconnectDatabase } = await import('../src/config/db.js');

const RUN_ID = Date.now().toString(36);
const TEST_PASS = 'MenuTest@Spice2026!';

const testUsers = {};
const tokens = {};
const createdUserIds = [];
const createdCategoryIds = [];
const createdItemIds = [];

let initialHistorical = {};

async function createAndLogin(key, role) {
  const phone = `7${String(Math.floor(100000000 + Math.random() * 899999999))}`;
  const passwordHash = await argon2.hash(TEST_PASS, {
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 1,
  });
  const user = await prisma.user.create({
    data: {
      name: `MenuTest ${key}`,
      email: `menutest-${RUN_ID}-${key}@spicecourtyard.test`,
      phone,
      passwordHash,
      role,
      active: true,
      twoFactorEnabled: false,
    },
  });
  createdUserIds.push(user.id);
  testUsers[key] = user;

  const res = await request(app)
    .post('/api/auth/login')
    .send({ identifier: user.email, password: TEST_PASS });
  assert.equal(res.status, 200);
  tokens[key] = res.body.accessToken;
}

before(async () => {
  initialHistorical = {
    orders: await prisma.order.count(),
    orderItems: await prisma.orderItem.count(),
    bills: await prisma.bill.count(),
    payments: await prisma.payment.count(),
  };

  await createAndLogin('owner', 'OWNER');
  await createAndLogin('receptionist', 'RECEPTIONIST');
  await createAndLogin('chef', 'CHEF');
  await createAndLogin('waiter', 'WAITER');
});

after(async () => {
  // Clean up synthetic menu test records safely (never touch Phase 1 seeded items/orders!)
  if (createdItemIds.length > 0) {
    await prisma.menuItem.deleteMany({ where: { id: { in: createdItemIds } } });
  }
  if (createdCategoryIds.length > 0) {
    await prisma.category.deleteMany({ where: { id: { in: createdCategoryIds } } });
  }
  if (createdUserIds.length > 0) {
    await prisma.auditLog.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.refreshToken.deleteMany({ where: { userId: { in: createdUserIds } } });
    await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  }
  await disconnectDatabase();
});

describe('Phase 3 — Menu Management & Public Homepage API', () => {
  let testCatId;
  let testCatName;
  let testItemId;
  let testItem2Id;

  // ---------------- CATEGORIES ----------------

  it('1. OWNER creates a category and writes an audit log entry', async () => {
    testCatName = `Test Specials ${RUN_ID}`;
    const res = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({
        name: testCatName,
        description: 'Temporary category for automated test suite.',
        sortOrder: 99,
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.category.name, testCatName);
    assert.equal(res.body.category.active, true);
    testCatId = res.body.category.id;
    createdCategoryIds.push(testCatId);

    const log = await prisma.auditLog.findFirst({
      where: { userId: testUsers.owner.id, action: 'CATEGORY_CREATED', entityId: String(testCatId) },
    });
    assert.ok(log);
  });

  it('2. Duplicate category name is rejected with 409', async () => {
    const res = await request(app)
      .post('/api/menu/categories')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ name: testCatName, sortOrder: 100 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'DUPLICATE_CATEGORY');
  });

  it('3. RECEPTIONIST updates category details; invalid ID returns 400', async () => {
    const badId = await request(app)
      .get('/api/menu/categories/abc')
      .set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(badId.status, 400);

    const res = await request(app)
      .patch(`/api/menu/categories/${testCatId}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ description: 'Updated seasonal specials description.' });
    assert.equal(res.status, 200);
    assert.equal(res.body.category.description, 'Updated seasonal specials description.');
  });

  it('4. Unauthorized roles (GUEST, CHEF, WAITER) cannot create/update/deactivate categories', async () => {
    assert.equal((await request(app).post('/api/menu/categories').send({ name: 'Anon Cat' })).status, 401);
    assert.equal(
      (await request(app).post('/api/menu/categories').set('Authorization', `Bearer ${tokens.chef}`).send({ name: 'Chef Cat' })).status,
      403
    );
    assert.equal(
      (await request(app).patch(`/api/menu/categories/${testCatId}/status`).set('Authorization', `Bearer ${tokens.waiter}`).send({ active: false })).status,
      403
    );
  });

  // ---------------- MENU ITEMS ----------------

  it('5. Creates menu items with exact decimal INR price & rejects invalid price / category / XSS URL', async () => {
    for (const badPrice of ['-50', '0', '12.345', 'abc']) {
      const bad = await request(app)
        .post('/api/menu/items')
        .set('Authorization', `Bearer ${tokens.owner}`)
        .send({ categoryId: testCatId, name: `Bad Price ${badPrice}`, price: badPrice, isVeg: true });
      assert.equal(bad.status, 400, `Expected invalid price ${badPrice} to fail`);
    }

    const badCat = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ categoryId: 999999, name: 'Ghost Dish', price: '199.00', isVeg: true });
    assert.equal(badCat.status, 400);
    assert.equal(badCat.body.error.code, 'INVALID_CATEGORY');

    const badUrl = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ categoryId: testCatId, name: 'XSS Dish', price: '199.00', isVeg: true, imageUrl: 'javascript:alert(1)' });
    assert.equal(badUrl.status, 400);

    const res1 = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({
        categoryId: testCatId,
        name: `Kesar Malai Paneer ${RUN_ID}`,
        description: 'Saffron-infused cottage cheese test dish.',
        price: '325.5',
        isVeg: true,
        available: true,
      });
    assert.equal(res1.status, 201);
    assert.equal(res1.body.item.price, '325.50');
    testItemId = res1.body.item.id;
    createdItemIds.push(testItemId);

    const res2 = await request(app)
      .post('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({
        categoryId: testCatId,
        name: `Pepper Chicken Roast ${RUN_ID}`,
        description: 'Spicy black pepper roasted chicken.',
        price: '410.00',
        isVeg: false,
        available: true,
      });
    assert.equal(res2.status, 201);
    testItem2Id = res2.body.item.id;
    createdItemIds.push(testItem2Id);
  });

  it('6. Updates menu item details and enforces RBAC (CHEF can toggle availability, WAITER read-only)', async () => {
    const upd = await request(app)
      .patch(`/api/menu/items/${testItemId}`)
      .set('Authorization', `Bearer ${tokens.receptionist}`)
      .send({ price: '350.00' });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.item.price, '350.00');

    // CHEF can toggle availability (sold out)
    const chefAvail = await request(app)
      .patch(`/api/menu/items/${testItemId}/availability`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({ available: false });
    assert.equal(chefAvail.status, 200);
    assert.equal(chefAvail.body.item.available, false);

    // CHEF cannot edit price/name or deactivate
    const chefEdit = await request(app)
      .patch(`/api/menu/items/${testItemId}`)
      .set('Authorization', `Bearer ${tokens.chef}`)
      .send({ price: '10.00' });
    assert.equal(chefEdit.status, 403);

    // WAITER cannot toggle availability or create items
    const waiterAvail = await request(app)
      .patch(`/api/menu/items/${testItemId}/availability`)
      .set('Authorization', `Bearer ${tokens.waiter}`)
      .send({ available: true });
    assert.equal(waiterAvail.status, 403);

    // WAITER CAN read menu items
    const waiterRead = await request(app)
      .get('/api/menu/items')
      .set('Authorization', `Bearer ${tokens.waiter}`);
    assert.equal(waiterRead.status, 200);
  });

  it('7. Public endpoints show active unavailable items, support search/filter/pagination, and hide inactive items', async () => {
    // Public restaurant info
    const restRes = await request(app).get('/api/menu/public/restaurant');
    assert.equal(restRes.status, 200);
    assert.equal(restRes.body.restaurant.currency, 'INR');
    assert.equal(restRes.body.restaurant.gstRate, '5.00');

    // Public featured popular dishes
    const featRes = await request(app).get('/api/menu/public/featured?limit=4');
    assert.equal(featRes.status, 200);
    assert.equal(featRes.body.items.length, 4);

    // Unavailable active item MUST still be visible on public menu with available: false
    const pubAvail = await request(app).get(`/api/menu/public/items?search=${RUN_ID}`);
    assert.equal(pubAvail.status, 200);
    const soldOutItem = pubAvail.body.items.find((i) => i.id === testItemId);
    assert.ok(soldOutItem);
    assert.equal(soldOutItem.available, false);

    // Veg filter + price range + pagination
    const vegOnly = await request(app).get(`/api/menu/public/items?categoryId=${testCatId}&isVeg=true&minPrice=300&maxPrice=400`);
    assert.equal(vegOnly.status, 200);
    assert.equal(vegOnly.body.items.length, 1);
    assert.equal(vegOnly.body.items[0].id, testItemId);

    const paged = await request(app).get('/api/menu/public/items?page=1&limit=5&sortBy=price&sortOrder=desc');
    assert.equal(paged.status, 200);
    assert.equal(paged.body.items.length, 5);
    assert.ok(Number(paged.body.items[0].price) >= Number(paged.body.items[1].price));

    // Invalid query rejected
    const badRange = await request(app).get('/api/menu/public/items?minPrice=500&maxPrice=100');
    assert.equal(badRange.status, 400);

    // Deactivate testItem2 -> hidden from public menu, visible to staff with includeInactive
    const deact = await request(app)
      .patch(`/api/menu/items/${testItem2Id}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: false });
    assert.equal(deact.status, 200);

    const pubAfterDeact = await request(app).get(`/api/menu/public/items?search=${RUN_ID}`);
    assert.equal(pubAfterDeact.body.items.some((i) => i.id === testItem2Id), false);

    const staffInactive = await request(app)
      .get(`/api/menu/items?includeInactive=true&search=${RUN_ID}`)
      .set('Authorization', `Bearer ${tokens.owner}`);
    assert.equal(staffInactive.body.items.some((i) => i.id === testItem2Id), true);

    // Reactivate testItem2
    const react = await request(app)
      .patch(`/api/menu/items/${testItem2Id}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: true });
    assert.equal(react.status, 200);
    assert.equal(react.body.item.active, true);
  });

  it('8. Deactivating a category hides it and its items from public endpoints', async () => {
    const deactCat = await request(app)
      .patch(`/api/menu/categories/${testCatId}/status`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ active: false });
    assert.equal(deactCat.status, 200);

    const pubCats = await request(app).get('/api/menu/public/categories');
    assert.equal(pubCats.body.categories.some((c) => c.id === testCatId), false);

    const pubItems = await request(app).get(`/api/menu/public/items?search=${RUN_ID}`);
    assert.equal(pubItems.body.items.length, 0);
  });

  it('9. Historical integrity: existing orders, order-item snapshots, bills & payments are untouched', async () => {
    // Pick a real seeded menu item that has historical order_items, update its description transiently
    // ONLY verifying snapshot immutability inside a transaction that rolls back or read-only comparison
    const sampleSnapshot = await prisma.orderItem.findFirst({
      include: { menuItem: true },
    });
    assert.ok(sampleSnapshot);
    const originalPrice = String(sampleSnapshot.unitPrice);
    const originalName = sampleSnapshot.name;
    const originalTax = String(sampleSnapshot.taxRate);

    // Update menu item price via API temporarily, check snapshot, then immediately restore exact original price
    const tempPrice = (Number(sampleSnapshot.menuItem.price) + 15).toFixed(2);
    const updRes = await request(app)
      .patch(`/api/menu/items/${sampleSnapshot.menuItem.id}`)
      .set('Authorization', `Bearer ${tokens.owner}`)
      .send({ price: tempPrice });
    assert.equal(updRes.status, 200);

    try {
      const recheck = await prisma.orderItem.findUnique({ where: { id: sampleSnapshot.id } });
      assert.equal(String(recheck.unitPrice), originalPrice);
      assert.equal(recheck.name, originalName);
      assert.equal(String(recheck.taxRate), originalTax);
    } finally {
      // Restore exact original price on the seeded menu item
      await prisma.menuItem.update({
        where: { id: sampleSnapshot.menuItem.id },
        data: { price: sampleSnapshot.menuItem.price },
      });
      await prisma.auditLog.deleteMany({
        where: { userId: testUsers.owner.id, entityId: String(sampleSnapshot.menuItem.id), action: 'MENU_ITEM_UPDATED' },
      });
    }

    assert.equal(await prisma.order.count(), initialHistorical.orders);
    assert.equal(await prisma.orderItem.count(), initialHistorical.orderItems);
    assert.equal(await prisma.bill.count(), initialHistorical.bills);
    assert.equal(await prisma.payment.count(), initialHistorical.payments);
  });
});

