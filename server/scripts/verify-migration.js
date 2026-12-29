/**
 * Comprehensive post-migration verification (read-only + rollback-only constraint probes).
 * Compares live MySQL source against live Supabase PostgreSQL target.
 *
 * Never modifies either database (constraint probes run inside a rolled-back transaction).
 * Never logs credentials or secret values.
 */

import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { PrismaClient as MysqlPrismaClient } from '@prisma/client';
import { PrismaClient as PgPrismaClient } from '../generated/postgresql/index.js';
import { normalizeNameKey } from '../src/utils/normalize.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const TABLES = [
  ['attendance', 'attendance'],
  ['audit_logs', 'auditLog'],
  ['bills', 'bill'],
  ['categories', 'category'],
  ['dining_tables', 'diningTable'],
  ['feedback', 'feedback'],
  ['ingredients', 'ingredient'],
  ['menu_items', 'menuItem'],
  ['order_items', 'orderItem'],
  ['orders', 'order'],
  ['payments', 'payment'],
  ['purchases', 'purchase'],
  ['recipe_items', 'recipeItem'],
  ['refresh_tokens', 'refreshToken'],
  ['settings', 'setting'],
  ['stock_movements', 'stockMovement'],
  ['suppliers', 'supplier'],
  ['table_sessions', 'tableSession'],
  ['users', 'user'],
];

function fmtDec(val) {
  if (val === null || val === undefined) return '0.00';
  const s = String(val);
  const [w, f = ''] = s.split('.');
  return `${w}.${f.padEnd(2, '0')}`;
}

async function main() {
  const mysql = new MysqlPrismaClient();
  const pg = new PgPrismaClient();
  const failures = [];

  try {
    // 1. Row counts
    console.log('=== 1. Row Count Reconciliation ===');
    let srcTotal = 0;
    let dstTotal = 0;
    for (const [table, model] of TABLES) {
      const s = await mysql[model].count();
      const d = await pg[model].count();
      srcTotal += s;
      dstTotal += d;
      const expected = table === 'refresh_tokens' ? 0 : s;
      const ok = d === expected;
      if (!ok) failures.push(`COUNT ${table}: src=${s}, expected=${expected}, dst=${d}`);
      console.log(`  ${table.padEnd(18)} src=${String(s).padStart(5)}  dst=${String(d).padStart(5)}  ${ok ? 'OK' : 'MISMATCH'}`);
    }
    console.log(`  TOTAL              src=${String(srcTotal).padStart(5)}  dst=${String(dstTotal).padStart(5)}`);

    // 2. Financial reconciliation
    console.log('\n=== 2. Financial Reconciliation ===');
    const srcBills = await mysql.$queryRaw`
      SELECT status, COUNT(*) AS cnt,
             COALESCE(SUM(subtotal), 0) AS subtotal,
             COALESCE(SUM(discount), 0) AS discount,
             COALESCE(SUM(service_charge), 0) AS service_charge,
             COALESCE(SUM(cgst), 0) AS cgst,
             COALESCE(SUM(sgst), 0) AS sgst,
             COALESCE(SUM(total), 0) AS total
      FROM bills GROUP BY status ORDER BY status
    `;
    const dstBills = await pg.$queryRaw`
      SELECT status::text AS status, COUNT(*)::bigint AS cnt,
             COALESCE(SUM(subtotal), 0)::numeric(14,2) AS subtotal,
             COALESCE(SUM(discount), 0)::numeric(14,2) AS discount,
             COALESCE(SUM(service_charge), 0)::numeric(14,2) AS service_charge,
             COALESCE(SUM(cgst), 0)::numeric(14,2) AS cgst,
             COALESCE(SUM(sgst), 0)::numeric(14,2) AS sgst,
             COALESCE(SUM(total), 0)::numeric(14,2) AS total
      FROM bills GROUP BY status ORDER BY status
    `;
    const normBill = (r) => ({
      status: r.status,
      cnt: Number(r.cnt),
      subtotal: fmtDec(r.subtotal),
      discount: fmtDec(r.discount),
      service_charge: fmtDec(r.service_charge),
      cgst: fmtDec(r.cgst),
      sgst: fmtDec(r.sgst),
      total: fmtDec(r.total),
    });
    const sb = srcBills.map(normBill).sort((a, b) => a.status.localeCompare(b.status));
    const db = dstBills.map(normBill).sort((a, b) => a.status.localeCompare(b.status));
    const billsMatch = JSON.stringify(sb) === JSON.stringify(db);
    if (!billsMatch) failures.push(`BILLS RECONCILIATION MISMATCH: src=${JSON.stringify(sb)} dst=${JSON.stringify(db)}`);
    console.log('  Bills match:', billsMatch ? 'EXACT MATCH' : 'MISMATCH');
    console.log('  Target bills by status:', db);

    const [srcPay] = await mysql.$queryRaw`
      SELECT COUNT(*) AS cnt,
             COALESCE(SUM(amount), 0) AS amount,
             COALESCE(SUM(amount_received), 0) AS amount_received,
             COALESCE(SUM(change_returned), 0) AS change_returned
      FROM payments
    `;
    const [dstPay] = await pg.$queryRaw`
      SELECT COUNT(*)::bigint AS cnt,
             COALESCE(SUM(amount), 0)::numeric(14,2) AS amount,
             COALESCE(SUM(amount_received), 0)::numeric(14,2) AS amount_received,
             COALESCE(SUM(change_returned), 0)::numeric(14,2) AS change_returned
      FROM payments
    `;
    const sp = {
      cnt: Number(srcPay.cnt),
      amount: fmtDec(srcPay.amount),
      amount_received: fmtDec(srcPay.amount_received),
      change_returned: fmtDec(srcPay.change_returned),
    };
    const dp = {
      cnt: Number(dstPay.cnt),
      amount: fmtDec(dstPay.amount),
      amount_received: fmtDec(dstPay.amount_received),
      change_returned: fmtDec(dstPay.change_returned),
    };
    const payMatch = JSON.stringify(sp) === JSON.stringify(dp);
    if (!payMatch) failures.push(`PAYMENTS RECONCILIATION MISMATCH: src=${JSON.stringify(sp)} dst=${JSON.stringify(dp)}`);
    console.log('  Payments match:', payMatch ? 'EXACT MATCH' : 'MISMATCH');
    console.log('  Target payments:', dp);

    // 3. Exact record-level comparisons
    console.log('\n=== 3. Record-Level Integrity Checks ===');
    const [sUsers, dUsers] = await Promise.all([
      mysql.user.findMany({ orderBy: { id: 'asc' }, select: { id: true, email: true, phone: true, role: true, active: true } }),
      pg.user.findMany({ orderBy: { id: 'asc' }, select: { id: true, email: true, phone: true, role: true, active: true } }),
    ]);
    const usersOk = JSON.stringify(sUsers) === JSON.stringify(dUsers);
    if (!usersOk) failures.push('USERS display/casing/status mismatch');
    console.log('  Users (incl. display casing):', usersOk ? 'EXACT MATCH' : 'MISMATCH');

    const [sCats, dCats] = await Promise.all([
      mysql.category.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, active: true, sortOrder: true } }),
      pg.category.findMany({ orderBy: { id: 'asc' }, select: { id: true, name: true, nameKey: true, active: true, sortOrder: true } }),
    ]);
    const catsOk = sCats.every((s, i) => dCats[i] && s.id === dCats[i].id && s.name === dCats[i].name && dCats[i].nameKey === normalizeNameKey(s.name));
    if (!catsOk) failures.push('CATEGORIES name/nameKey mismatch');
    console.log('  Categories (display + nameKey):', catsOk ? 'EXACT MATCH' : 'MISMATCH');

    const [sItems, dItems] = await Promise.all([
      mysql.menuItem.findMany({ orderBy: { id: 'asc' }, select: { id: true, categoryId: true, name: true, price: true, isVeg: true, available: true, active: true } }),
      pg.menuItem.findMany({ orderBy: { id: 'asc' }, select: { id: true, categoryId: true, name: true, nameKey: true, price: true, isVeg: true, available: true, active: true } }),
    ]);
    const itemsOk = sItems.every((s, i) => {
      const d = dItems[i];
      return d && s.id === d.id && s.categoryId === d.categoryId && s.name === d.name && d.nameKey === normalizeNameKey(s.name) && fmtDec(s.price) === fmtDec(d.price);
    });
    if (!itemsOk) failures.push('MENU_ITEMS mismatch');
    console.log('  Menu items (display + nameKey + price):', itemsOk ? 'EXACT MATCH' : 'MISMATCH');

    const [sBillRows, dBillRows] = await Promise.all([
      mysql.bill.findMany({ orderBy: { id: 'asc' }, select: { id: true, sessionId: true, billNumber: true, subtotal: true, discount: true, serviceCharge: true, cgst: true, sgst: true, total: true, status: true } }),
      pg.bill.findMany({ orderBy: { id: 'asc' }, select: { id: true, sessionId: true, billNumber: true, subtotal: true, discount: true, serviceCharge: true, cgst: true, sgst: true, total: true, status: true } }),
    ]);
    const billsRowOk = sBillRows.length === dBillRows.length && sBillRows.every((s, i) => {
      const d = dBillRows[i];
      return s.id === d.id && s.sessionId === d.sessionId && s.billNumber === d.billNumber &&
        s.status === d.status && fmtDec(s.subtotal) === fmtDec(d.subtotal) &&
        fmtDec(s.discount) === fmtDec(d.discount) && fmtDec(s.serviceCharge) === fmtDec(d.serviceCharge) &&
        fmtDec(s.cgst) === fmtDec(d.cgst) && fmtDec(s.sgst) === fmtDec(d.sgst) &&
        fmtDec(s.total) === fmtDec(d.total);
    });
    if (!billsRowOk) failures.push('BILL row-by-row comparison failed');
    console.log('  Bills row-by-row:', billsRowOk ? `EXACT MATCH (${dBillRows.length})` : 'MISMATCH');

    const [sPayRows, dPayRows] = await Promise.all([
      mysql.payment.findMany({ orderBy: { id: 'asc' }, select: { id: true, billId: true, method: true, amount: true, referenceNumber: true, receivedById: true } }),
      pg.payment.findMany({ orderBy: { id: 'asc' }, select: { id: true, billId: true, method: true, amount: true, referenceNumber: true, receivedById: true } }),
    ]);
    const payRowOk = sPayRows.length === dPayRows.length && sPayRows.every((s, i) => {
      const d = dPayRows[i];
      return s.id === d.id && s.billId === d.billId && s.method === d.method &&
        s.referenceNumber === d.referenceNumber && s.receivedById === d.receivedById &&
        fmtDec(s.amount) === fmtDec(d.amount);
    });
    if (!payRowOk) failures.push('PAYMENT row-by-row comparison failed');
    console.log('  Payments row-by-row:', payRowOk ? `EXACT MATCH (${dPayRows.length})` : 'MISMATCH');

    const [sOi, dOi] = await Promise.all([
      mysql.orderItem.findMany({ orderBy: { id: 'asc' }, select: { id: true, orderId: true, menuItemId: true, name: true, unitPrice: true, taxRate: true, quantity: true } }),
      pg.orderItem.findMany({ orderBy: { id: 'asc' }, select: { id: true, orderId: true, menuItemId: true, name: true, unitPrice: true, taxRate: true, quantity: true } }),
    ]);
    const oiOk = sOi.length === dOi.length && sOi.every((s, i) => {
      const d = dOi[i];
      return s.id === d.id && s.orderId === d.orderId && s.menuItemId === d.menuItemId &&
        s.name === d.name && s.quantity === d.quantity &&
        fmtDec(s.unitPrice) === fmtDec(d.unitPrice) && fmtDec(s.taxRate) === fmtDec(d.taxRate);
    });
    if (!oiOk) failures.push('ORDER_ITEMS row-by-row comparison failed');
    console.log('  Order items row-by-row:', oiOk ? `EXACT MATCH (${dOi.length})` : 'MISMATCH');

    const [sSess, dSess] = await Promise.all([
      mysql.tableSession.findMany({ orderBy: { id: 'asc' }, select: { id: true, tableId: true, waiterId: true, status: true } }),
      pg.tableSession.findMany({ orderBy: { id: 'asc' }, select: { id: true, tableId: true, waiterId: true, status: true } }),
    ]);
    const sessOk = JSON.stringify(sSess) === JSON.stringify(dSess);
    if (!sessOk) failures.push('TABLE_SESSIONS mismatch');
    console.log('  Table sessions row-by-row:', sessOk ? `EXACT MATCH (${dSess.length})` : 'MISMATCH');

    // 4. Case-insensitive lookup verification for uppercase test email
    const upperEmailUser = await pg.user.findFirst({
      where: { email: { equals: 'tabletest-my3hjdja-waiterb@spicecourtyard.test', mode: 'insensitive' } },
      select: { id: true, email: true },
    });
    const ciOk = upperEmailUser && upperEmailUser.id === 149 && upperEmailUser.email === 'tabletest-my3hjdja-waiterB@spicecourtyard.test';
    if (!ciOk) failures.push('Case-insensitive email lookup failed for user #149');
    console.log('  Case-insensitive email lookup (user #149):', ciOk ? 'OK (original casing preserved)' : 'FAIL');

    // 5. Sequence validation
    console.log('\n=== 4. PostgreSQL Sequence Validation ===');
    for (const [table] of TABLES) {
      const [{ max_id, row_cnt }] = await pg.$queryRawUnsafe(`
        SELECT COALESCE(MAX(id), 0)::bigint AS max_id, COUNT(*)::bigint AS row_cnt FROM "public"."${table}"
      `);
      const [{ last_value, is_called }] = await pg.$queryRawUnsafe(`
        SELECT last_value::bigint AS last_value, is_called FROM "public"."${table}_id_seq"
      `);
      const ok = Number(row_cnt) === 0
        ? (Number(last_value) >= 1 && !is_called)
        : (Number(last_value) >= Number(max_id) && Boolean(is_called));
      if (!ok) failures.push(`SEQUENCE ${table}_id_seq: last_value=${last_value} is_called=${is_called} max_id=${max_id}`);
      console.log(`  ${table.padEnd(18)} max_id=${String(max_id).padStart(5)}  seq=${String(last_value).padStart(5)}  is_called=${String(is_called).padEnd(5)}  ${ok ? 'OK' : 'FAIL'}`);
    }

    // 6. Custom indexes, collation & RLS check
    console.log('\n=== 5. Indexes, Collation & RLS Validation ===');
    const customIndexes = await pg.$queryRaw`
      SELECT indexname, indexdef FROM pg_indexes
      WHERE schemaname = 'public'
        AND (indexname LIKE '%_lower_key' OR indexname = 'table_sessions_active_table_id_key')
      ORDER BY indexname
    `;
    console.log(`  Custom unique indexes found: ${customIndexes.length}/12`);
    if (customIndexes.length !== 12) failures.push(`Expected 12 custom unique indexes, found ${customIndexes.length}`);

    const rlsRows = await pg.$queryRaw`
      SELECT tablename, rowsecurity FROM pg_tables
      WHERE schemaname = 'public' ORDER BY tablename
    `;
    const rlsMissing = rlsRows.filter((r) => !r.rowsecurity).map((r) => r.tablename);
    if (rlsMissing.length > 0) failures.push(`Tables without RLS: ${rlsMissing.join(', ')}`);
    console.log(`  RLS enabled tables: ${rlsRows.filter((r) => r.rowsecurity).length}/${rlsRows.length}`);

    const colls = await pg.$queryRaw`
      SELECT a.attname, c.relname, coll.collname
      FROM pg_attribute a
      JOIN pg_class c ON a.attrelid = c.oid
      JOIN pg_namespace n ON c.relnamespace = n.oid
      JOIN pg_collation coll ON a.attcollation = coll.oid
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND a.attname = 'name_key'
      ORDER BY c.relname
    `;
    console.log('  name_key collations:', colls);
    if (colls.length !== 2 || !colls.every((c) => c.collname === 'app_case_accent_insensitive')) {
      failures.push('Expected app_case_accent_insensitive collation on categories.name_key and menu_items.name_key');
    }

    // 7. Rollback-only uniqueness constraint probe (zero net DB mutation!)
    console.log('\n=== 6. Constraint Probes (inside rolled-back transactions) ===');
    const probeCheck = async (label, fn) => {
      try {
        await pg.$transaction(async (tx) => {
          await fn(tx);
          throw new Error('__ROLLBACK_OK_NO_ERROR__');
        });
      } catch (err) {
        if (err.message === '__ROLLBACK_OK_NO_ERROR__') {
          failures.push(`Constraint probe did NOT reject invalid duplicate: ${label}`);
          console.log(`  ${label}: FAIL (was allowed!)`);
        } else {
          console.log(`  ${label}: PASS (rejected with ${err.code || err.message.split('\n')[0]})`);
        }
      }
    };

    await probeCheck('Duplicate users.email (different case)', async (tx) => {
      await tx.user.create({
        data: { name: 'Dup', phone: '9999900001', email: 'OWNER@SPICECOURTYARD.IN', passwordHash: 'x', role: 'WAITER' },
      });
    });

    await probeCheck('Duplicate categories.name_key (different case)', async (tx) => {
      const cat = await tx.category.findFirst({ orderBy: { id: 'asc' } });
      await tx.category.create({ data: { name: cat.name.toUpperCase(), nameKey: cat.name.toUpperCase() } });
    });

    await probeCheck('Duplicate active table_session on same table', async (tx) => {
      const t = await tx.diningTable.findFirst({ orderBy: { id: 'asc' } });
      await tx.tableSession.create({ data: { tableId: t.id, guestName: 'A', guestPhone: '9000000001', sessionTokenHash: 'tok_probe_1_' + Date.now(), status: 'OPEN' } });
      await tx.tableSession.create({ data: { tableId: t.id, guestName: 'B', guestPhone: '9000000002', sessionTokenHash: 'tok_probe_2_' + Date.now(), status: 'BILL_REQUESTED' } });
    });

    if (failures.length > 0) {
      console.error('\n=== VERIFICATION FAILED ===');
      for (const f of failures) console.error('  -', f);
      process.exitCode = 1;
    } else {
      console.log('\n=== VERIFICATION PASSED: ALL CHECKS 100% GREEN ===');
    }
  } finally {
    await mysql.$disconnect();
    await pg.$disconnect();
  }
}

main().catch((err) => {
  console.error('[verify] ERROR:', err.message);
  process.exitCode = 1;
});
