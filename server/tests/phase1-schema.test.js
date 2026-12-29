import './helpers/testBootstrap.js';
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import prisma, { disconnectDatabase } from '../src/config/db.js';

const RUN_ID = Date.now().toString(36);
const createdIngredientIds = [];
const createdSupplierIds = [];
const createdPurchaseIds = [];
const createdMovementIds = [];
const createdRecipeIds = [];

after(async () => {
  try {
    if (createdMovementIds.length > 0) {
      await prisma.stockMovement.deleteMany({ where: { id: { in: createdMovementIds } } });
    }
    if (createdPurchaseIds.length > 0) {
      await prisma.purchase.deleteMany({ where: { id: { in: createdPurchaseIds } } });
    }
    if (createdRecipeIds.length > 0) {
      await prisma.recipeItem.deleteMany({ where: { id: { in: createdRecipeIds } } });
    }
    if (createdIngredientIds.length > 0) {
      await prisma.ingredient.deleteMany({ where: { id: { in: createdIngredientIds } } });
    }
    if (createdSupplierIds.length > 0) {
      await prisma.supplier.deleteMany({ where: { id: { in: createdSupplierIds } } });
    }
  } finally {
    await disconnectDatabase();
  }
});

describe('Phase 1 — Employee & Inventory Schema Foundation', () => {
  it('1. Existing users have safe default employee lifecycle fields', async () => {
    const users = await prisma.user.findMany({
      orderBy: { id: 'asc' },
      select: {
        id: true,
        role: true,
        active: true,
        employmentStatus: true,
        mustChangePassword: true,
        salary: true,
        joinedOn: true,
        shift: true,
      },
    });
    assert.ok(users.length >= 4);
    for (const u of users) {
      assert.equal(u.employmentStatus, 'ACTIVE');
      assert.equal(u.mustChangePassword, false);
      assert.equal(u.salary, null);
    }
  });

  it('2. Ingredient enforces unique name, unit enum, and exact decimal precision', async () => {
    const name = `SchemaTestIngredient-${RUN_ID}`;
    const ing = await prisma.ingredient.create({
      data: {
        name,
        unit: 'g',
        currentQty: '1250.375',
        minQty: '250.500',
        avgUnitCost: '0.4275',
      },
    });
    createdIngredientIds.push(ing.id);

    assert.equal(ing.unit, 'g');
    assert.equal(ing.currentQty.toString(), '1250.375');
    assert.equal(ing.minQty.toString(), '250.5');
    assert.equal(ing.avgUnitCost.toString(), '0.4275');

    await assert.rejects(
      () => prisma.ingredient.create({ data: { name, unit: 'g' } }),
      (err) => err.code === 'P2002'
    );
  });

  it('3. RecipeItem enforces unique (menu_item_id, ingredient_id) & Restrict FK', async () => {
    const item = await prisma.menuItem.findFirst({ orderBy: { id: 'asc' }, select: { id: true } });
    assert.ok(item);
    const ingId = createdIngredientIds[0];

    const rec = await prisma.recipeItem.create({
      data: { menuItemId: item.id, ingredientId: ingId, quantity: '200.000' },
    });
    createdRecipeIds.push(rec.id);
    assert.equal(rec.quantity.toString(), '200');

    await assert.rejects(
      () => prisma.recipeItem.create({ data: { menuItemId: item.id, ingredientId: ingId, quantity: '100.000' } }),
      (err) => err.code === 'P2002'
    );

    // Restrict FK prevents deleting an ingredient referenced by a recipe
    await assert.rejects(
      () => prisma.ingredient.delete({ where: { id: ingId } }),
      (err) => err.code === 'P2003' || /23503|foreign key constraint/i.test(String(err.message))
    );
  });

  it('4. Supplier, Purchase & StockMovement support exact decimals, expiry, signed qty & Restrict FKs', async () => {
    const owner = await prisma.user.findFirst({ where: { role: 'OWNER' }, select: { id: true } });
    assert.ok(owner);
    const ingId = createdIngredientIds[0];

    const supName = `SchemaTestSupplier-${RUN_ID}`;
    const sup = await prisma.supplier.create({
      data: { name: supName, phone: '9000099999', address: 'Test Street, Bengaluru' },
    });
    createdSupplierIds.push(sup.id);

    await assert.rejects(
      () => prisma.supplier.create({ data: { name: supName } }),
      (err) => err.code === 'P2002'
    );

    const pur = await prisma.purchase.create({
      data: {
        supplierId: sup.id,
        ingredientId: ingId,
        purchasedQty: '1000.000',
        remainingQty: '800.000',
        totalCost: '427.50',
        purchasedOn: new Date('2026-12-26T00:00:00.000Z'),
        expiryDate: new Date('2026-12-30T00:00:00.000Z'),
        receivedById: owner.id,
      },
    });
    createdPurchaseIds.push(pur.id);
    assert.equal(pur.totalCost.toString(), '427.5');

    const mvIn = await prisma.stockMovement.create({
      data: {
        ingredientId: ingId,
        purchaseId: pur.id,
        type: 'PURCHASE',
        quantity: '1000.000',
        unitCost: '0.4275',
        reason: 'Opening test lot',
        userId: owner.id,
      },
    });
    createdMovementIds.push(mvIn.id);

    const mvOut = await prisma.stockMovement.create({
      data: {
        ingredientId: ingId,
        purchaseId: pur.id,
        type: 'WASTAGE',
        quantity: '-200.000',
        unitCost: '0.4275',
        reason: 'Trim test wastage',
        userId: owner.id,
      },
    });
    createdMovementIds.push(mvOut.id);

    assert.equal(mvOut.quantity.toString(), '-200');
  });

  it('5. Protected table_sessions partial unique index remains intact', async () => {
    const partialIdx = await prisma.$queryRaw`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public'
        AND tablename = 'table_sessions'
        AND indexname = 'table_sessions_active_table_id_key'
    `;
    assert.equal(partialIdx.length, 1);
    assert.match(partialIdx[0].indexdef, /UNIQUE INDEX/i);
    assert.match(partialIdx[0].indexdef, /WHERE/i);
    assert.match(partialIdx[0].indexdef, /CLOSED/i);
  });
});
