/**
 * Safe, repeatable MySQL -> Supabase PostgreSQL data migration utility.
 *
 * Safety guarantees:
 * - Read-only against MySQL source (`@prisma/client`).
 * - Never deletes, truncates, resets, or upserts target rows.
 * - Refuses to start if target schema is incomplete, has unexpected tables,
 *   or already contains any rows (partial-migration protection).
 * - Preserves primary keys, foreign keys, timestamps, exact Decimal strings,
 *   JSON values (SQL NULL via Prisma.DbNull), enums, and original display casing.
 * - Excludes `refresh_tokens` rows only (table preserved, left empty).
 * - Runs all inserts inside a single atomic PostgreSQL transaction so any failure
 *   rolls back cleanly with zero partial data left behind.
 * - Synchronizes all 19 PostgreSQL serial sequences after commit and verifies
 *   exact row counts for every table.
 * - Never logs credentials or connection strings.
 *
 * Usage:
 *   node scripts/migrate-mysql-to-postgres.js [--dry-run]
 */

import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { PrismaClient as MysqlPrismaClient } from '@prisma/client';
import {
  Prisma as PgPrisma,
  PrismaClient as PgPrismaClient,
} from '../generated/postgresql/index.js';
import { normalizeNameKey } from '../src/utils/normalize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const DRY_RUN = process.argv.includes('--dry-run');
const BATCH_SIZE = 200;

const EXPECTED_TABLES = [
  'attendance',
  'audit_logs',
  'bills',
  'categories',
  'dining_tables',
  'feedback',
  'ingredients',
  'menu_items',
  'order_items',
  'orders',
  'payments',
  'purchases',
  'recipe_items',
  'refresh_tokens',
  'settings',
  'stock_movements',
  'suppliers',
  'table_sessions',
  'users',
];

function dec(value) {
  return value === null || value === undefined ? null : value.toString();
}

function jsonVal(value) {
  return value === null || value === undefined ? PgPrisma.DbNull : value;
}

// Strict FK dependency order (refresh_tokens intentionally excluded from transfer).
const IMPORT_PLAN = [
  {
    table: 'users',
    model: 'user',
    map: (r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      email: r.email,
      passwordHash: r.passwordHash,
      role: r.role,
      active: r.active,
      twoFactorSecret: r.twoFactorSecret,
      twoFactorEnabled: r.twoFactorEnabled,
      twoFactorRecoveryCodes: jsonVal(r.twoFactorRecoveryCodes),
      failedLoginAttempts: r.failedLoginAttempts,
      lockedUntil: r.lockedUntil,
      lastLoginAt: r.lastLoginAt,
      lastActivityAt: r.lastActivityAt,
      joinedOn: r.joinedOn,
      shift: r.shift,
      salary: dec(r.salary),
      mustChangePassword: r.mustChangePassword,
      employmentStatus: r.employmentStatus,
      suspendedAt: r.suspendedAt,
      terminatedAt: r.terminatedAt,
      statusReason: r.statusReason,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'dining_tables',
    model: 'diningTable',
    map: (r) => ({
      id: r.id,
      number: r.number,
      label: r.label,
      seats: r.seats,
      qrToken: r.qrToken,
      qrTokenEncrypted: r.qrTokenEncrypted,
      qrVersion: r.qrVersion,
      qrRotatedAt: r.qrRotatedAt,
      active: r.active,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'categories',
    model: 'category',
    map: (r) => ({
      id: r.id,
      name: r.name,
      nameKey: normalizeNameKey(r.name),
      description: r.description,
      sortOrder: r.sortOrder,
      active: r.active,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'ingredients',
    model: 'ingredient',
    map: (r) => ({
      id: r.id,
      name: r.name,
      unit: r.unit,
      currentQty: dec(r.currentQty),
      minQty: dec(r.minQty),
      avgUnitCost: dec(r.avgUnitCost),
      active: r.active,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'suppliers',
    model: 'supplier',
    map: (r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone,
      address: r.address,
      active: r.active,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'settings',
    model: 'setting',
    map: (r) => ({
      id: r.id,
      restaurantName: r.restaurantName,
      address: r.address,
      gstin: r.gstin,
      fssaiNumber: r.fssaiNumber,
      gstRate: dec(r.gstRate),
      serviceChargeRate: dec(r.serviceChargeRate),
      policies: r.policies,
      timings: r.timings,
      contactPhone: r.contactPhone,
      contactEmail: r.contactEmail,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'table_sessions',
    model: 'tableSession',
    map: (r) => ({
      id: r.id,
      tableId: r.tableId,
      waiterId: r.waiterId,
      guestName: r.guestName,
      guestPhone: r.guestPhone,
      sessionTokenHash: r.sessionTokenHash,
      status: r.status,
      closedById: r.closedById,
      closedAt: r.closedAt,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'menu_items',
    model: 'menuItem',
    map: (r) => ({
      id: r.id,
      categoryId: r.categoryId,
      name: r.name,
      nameKey: normalizeNameKey(r.name),
      description: r.description,
      price: dec(r.price),
      isVeg: r.isVeg,
      imageUrl: r.imageUrl,
      available: r.available,
      active: r.active,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'attendance',
    model: 'attendance',
    map: (r) => ({
      id: r.id,
      userId: r.userId,
      date: r.date,
      status: r.status,
      checkInAt: r.checkInAt,
      checkOutAt: r.checkOutAt,
      correctionReason: r.correctionReason,
      markedById: r.markedById,
      updatedById: r.updatedById,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'recipe_items',
    model: 'recipeItem',
    map: (r) => ({
      id: r.id,
      menuItemId: r.menuItemId,
      ingredientId: r.ingredientId,
      quantity: dec(r.quantity),
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'orders',
    model: 'order',
    map: (r) => ({
      id: r.id,
      sessionId: r.sessionId,
      status: r.status,
      notes: r.notes,
      approvedById: r.approvedById,
      approvedAt: r.approvedAt,
      preparingById: r.preparingById,
      preparingAt: r.preparingAt,
      readyById: r.readyById,
      readyAt: r.readyAt,
      servedById: r.servedById,
      servedAt: r.servedAt,
      cancelReason: r.cancelReason,
      idempotencyKey: r.idempotencyKey,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'bills',
    model: 'bill',
    map: (r) => ({
      id: r.id,
      sessionId: r.sessionId,
      billNumber: r.billNumber,
      subtotal: dec(r.subtotal),
      discount: dec(r.discount),
      discountReason: r.discountReason,
      serviceCharge: dec(r.serviceCharge),
      serviceChargeAccepted: r.serviceChargeAccepted,
      cgst: dec(r.cgst),
      sgst: dec(r.sgst),
      gstRate: dec(r.gstRate),
      total: dec(r.total),
      status: r.status,
      generatedById: r.generatedById,
      cancelReason: r.cancelReason,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'order_items',
    model: 'orderItem',
    map: (r) => ({
      id: r.id,
      orderId: r.orderId,
      menuItemId: r.menuItemId,
      name: r.name,
      unitPrice: dec(r.unitPrice),
      taxRate: dec(r.taxRate),
      quantity: r.quantity,
      notes: r.notes,
      createdAt: r.createdAt,
    }),
  },
  {
    table: 'payments',
    model: 'payment',
    map: (r) => ({
      id: r.id,
      billId: r.billId,
      method: r.method,
      amount: dec(r.amount),
      amountReceived: dec(r.amountReceived),
      changeReturned: dec(r.changeReturned),
      referenceNumber: r.referenceNumber,
      idempotencyKey: r.idempotencyKey,
      receivedById: r.receivedById,
      createdAt: r.createdAt,
    }),
  },
  {
    table: 'feedback',
    model: 'feedback',
    map: (r) => ({
      id: r.id,
      sessionId: r.sessionId,
      billId: r.billId,
      rating: r.rating,
      comment: r.comment,
      createdAt: r.createdAt,
    }),
  },
  {
    table: 'audit_logs',
    model: 'auditLog',
    map: (r) => ({
      id: r.id,
      userId: r.userId,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      oldValue: jsonVal(r.oldValue),
      newValue: jsonVal(r.newValue),
      ipAddress: r.ipAddress,
      createdAt: r.createdAt,
    }),
  },
  {
    table: 'purchases',
    model: 'purchase',
    map: (r) => ({
      id: r.id,
      supplierId: r.supplierId,
      ingredientId: r.ingredientId,
      purchasedQty: dec(r.purchasedQty),
      remainingQty: dec(r.remainingQty),
      totalCost: dec(r.totalCost),
      purchasedOn: r.purchasedOn,
      expiryDate: r.expiryDate,
      receivedById: r.receivedById,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    }),
  },
  {
    table: 'stock_movements',
    model: 'stockMovement',
    map: (r) => ({
      id: r.id,
      ingredientId: r.ingredientId,
      purchaseId: r.purchaseId,
      type: r.type,
      quantity: dec(r.quantity),
      unitCost: dec(r.unitCost),
      reason: r.reason,
      orderId: r.orderId,
      userId: r.userId,
      createdAt: r.createdAt,
    }),
  },
];

async function assertTargetIsCleanAndReady(pg) {
  const tables = await pg.$queryRaw`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `;
  const actual = tables.map((t) => t.table_name).sort();
  const expected = [...EXPECTED_TABLES].sort();

  const missing = expected.filter((t) => !actual.includes(t));
  const unexpected = actual.filter((t) => !expected.includes(t));

  if (missing.length > 0 || unexpected.length > 0) {
    throw new Error(
      `Target schema mismatch. Missing: [${missing.join(', ')}]. Unexpected: [${unexpected.join(', ')}]. Refusing to migrate.`
    );
  }

  // Verify every table in PostgreSQL is completely empty (detect partial migration or existing prod data).
  const nonEmpty = [];
  for (const table of expected) {
    const [{ cnt }] = await pg.$queryRawUnsafe(
      `SELECT COUNT(*)::bigint AS cnt FROM "public"."${table}"`
    );
    if (Number(cnt) > 0) {
      nonEmpty.push(`${table}=${cnt}`);
    }
  }
  if (nonEmpty.length > 0) {
    throw new Error(
      `Target database already contains data (${nonEmpty.join(', ')}). Refusing to overwrite or resume a partial migration.`
    );
  }
}

async function main() {
  if (!process.env.DATABASE_URL || !process.env.POSTGRES_DATABASE_URL) {
    throw new Error('Both DATABASE_URL (MySQL source) and POSTGRES_DATABASE_URL (Supabase target) are required.');
  }

  console.log(`[migrate] Starting MySQL -> Supabase PostgreSQL migration (dryRun=${DRY_RUN})`);

  const mysql = new MysqlPrismaClient();
  const pg = new PgPrismaClient();

  try {
    const [{ srcDb }] = await mysql.$queryRaw`SELECT DATABASE() AS srcDb`;
    const [{ dstdb }] = await pg.$queryRaw`SELECT current_database() AS dstdb`;
    console.log(`[migrate] Source MySQL DB: ${srcDb}`);
    console.log(`[migrate] Target PostgreSQL DB: ${dstdb}`);

    // 1. Safety preflight on target
    await assertTargetIsCleanAndReady(pg);
    console.log('[migrate] Target preflight passed: all 19 tables present and empty.');

    // 2. Read all source data (read-only) in dependency order
    const sourceData = [];
    const sourceCounts = {};
    let totalToTransfer = 0;

    for (const step of IMPORT_PLAN) {
      const rows = await mysql[step.model].findMany({ orderBy: { id: 'asc' } });
      const mapped = rows.map(step.map);
      sourceData.push({ ...step, rows: mapped });
      sourceCounts[step.table] = mapped.length;
      totalToTransfer += mapped.length;
      console.log(`[migrate] Read ${step.table}: ${mapped.length} rows`);
    }

    const skippedRefreshTokens = await mysql.refreshToken.count();
    console.log(`[migrate] Excluded refresh_tokens: ${skippedRefreshTokens} rows (table left empty).`);
    console.log(`[migrate] Total rows staged for transfer: ${totalToTransfer}`);

    // Sanity check unique nameKey collisions before writing
    const catKeys = new Set();
    const catEntry = sourceData.find((s) => s.table === 'categories');
    for (const c of catEntry.rows) {
      if (catKeys.has(c.nameKey)) {
        throw new Error(`Duplicate normalized category nameKey detected: "${c.nameKey}"`);
      }
      catKeys.add(c.nameKey);
    }

    const menuKeys = new Set();
    const menuEntry = sourceData.find((s) => s.table === 'menu_items');
    for (const m of menuEntry.rows) {
      const k = `${m.categoryId}:${m.nameKey}`;
      if (menuKeys.has(k)) {
        throw new Error(`Duplicate normalized menu_item nameKey detected: "${k}"`);
      }
      menuKeys.add(k);
    }

    if (DRY_RUN) {
      console.log('[migrate] DRY RUN complete. Zero rows written to PostgreSQL.');
      return;
    }

    // 3. Atomic transaction import (no skips, no upserts, preserves all IDs)
    console.log('[migrate] Importing into PostgreSQL inside a single atomic transaction...');
    await pg.$transaction(
      async (tx) => {
        for (const step of sourceData) {
          if (step.rows.length === 0) {
            console.log(`[migrate]   -> ${step.table}: 0 rows (skipped empty)`);
            continue;
          }
          let inserted = 0;
          for (let i = 0; i < step.rows.length; i += BATCH_SIZE) {
            const batch = step.rows.slice(i, i + BATCH_SIZE);
            const res = await tx[step.model].createMany({ data: batch });
            if (res.count !== batch.length) {
              throw new Error(
                `Row count mismatch during insert for ${step.table}: expected ${batch.length}, inserted ${res.count}`
              );
            }
            inserted += res.count;
          }
          console.log(`[migrate]   -> ${step.table}: inserted ${inserted}/${step.rows.length} rows`);
        }
      },
      { maxWait: 30000, timeout: 180000 }
    );

    // 4. Synchronize all PostgreSQL serial sequences
    console.log('[migrate] Synchronizing PostgreSQL serial sequences...');
    const seqResults = [];
    for (const table of EXPECTED_TABLES) {
      const rows = await pg.$queryRawUnsafe(`
        SELECT setval(
          pg_get_serial_sequence('"public"."${table}"', 'id'),
          COALESCE((SELECT MAX(id) FROM "public"."${table}"), 1),
          (SELECT COUNT(*) > 0 FROM "public"."${table}")
        ) AS next_val
      `);
      seqResults.push({ table, seqVal: Number(rows[0].next_val) });
    }
    console.log('[migrate] Sequences synchronized:', seqResults);

    // 5. Verify target row counts match source counts 100%
    console.log('[migrate] Verifying imported row counts...');
    let totalImported = 0;
    const mismatches = [];
    for (const step of IMPORT_PLAN) {
      const targetCount = await pg[step.model].count();
      const srcCount = sourceCounts[step.table];
      totalImported += targetCount;
      if (targetCount !== srcCount) {
        mismatches.push(`${step.table}: source=${srcCount} target=${targetCount}`);
      }
    }
    const targetRefreshCount = await pg.refreshToken.count();
    if (targetRefreshCount !== 0) {
      mismatches.push(`refresh_tokens: expected=0 target=${targetRefreshCount}`);
    }

    if (mismatches.length > 0) {
      throw new Error(`Post-migration count verification FAILED: ${mismatches.join('; ')}`);
    }

    console.log(
      `[migrate] SUCCESS: Migrated ${totalImported} rows across ${IMPORT_PLAN.length} tables (refresh_tokens=0).`
    );
  } finally {
    await mysql.$disconnect();
    await pg.$disconnect();
  }
}

main().catch((err) => {
  console.error('[migrate] FAILED:', err.message);
  process.exitCode = 1;
});
