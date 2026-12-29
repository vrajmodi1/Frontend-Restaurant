/**
 * Idempotent Development Sample Seed — Inventory Foundation (Phase 1).
 *
 * Inserts a small, safe set of fictional suppliers and ingredients ONLY where
 * they do not already exist. Never overwrites existing records, never adds
 * employee salaries or personal data, and leaves `current_qty = 0.000` so
 * `current_qty == SUM(stock_movements.quantity)` holds strictly.
 *
 * Usage:
 *   POSTGRES_DATABASE_URL="postgresql://..." node prisma/seedInventory.js
 */
import dotenv from 'dotenv';
import { PrismaClient } from '../generated/postgresql/index.js';

dotenv.config();

const prisma = new PrismaClient();

const SAMPLE_SUPPLIERS = [
  {
    name: 'Kaveri Dairy Suppliers',
    phone: '9845099001',
    address: 'HAL 2nd Stage, Indiranagar, Bengaluru 560038',
  },
  {
    name: 'Sabarmati Fresh Produce',
    phone: '9845099002',
    address: 'Yeshwanthpur APMC Market, Bengaluru 560022',
  },
];

const SAMPLE_INGREDIENTS = [
  { name: 'Paneer', unit: 'g', minQty: '1000.000' },
  { name: 'Fresh Cream', unit: 'ml', minQty: '500.000' },
  { name: 'Butter', unit: 'g', minQty: '500.000' },
  { name: 'Basmati Rice', unit: 'g', minQty: '2000.000' },
  { name: 'Tomato Puree', unit: 'ml', minQty: '1000.000' },
  { name: 'Chicken Breast', unit: 'g', minQty: '1500.000' },
  { name: 'Fresh Lime', unit: 'piece', minQty: '20.000' },
  { name: 'Milk', unit: 'ml', minQty: '2000.000' },
  { name: 'Garlic', unit: 'g', minQty: '400.000' },
  { name: 'Mint Leaves', unit: 'g', minQty: '200.000' },
];

async function main() {
  const [{ db }] = await prisma.$queryRaw`SELECT current_database() AS db`;
  console.log(`[seedInventory] Connected database: ${db}`);

  let suppliersCreated = 0;
  for (const s of SAMPLE_SUPPLIERS) {
    const existing = await prisma.supplier.findFirst({ where: { name: { equals: s.name, mode: 'insensitive' } } });
    if (!existing) {
      await prisma.supplier.create({
        data: {
          name: s.name,
          phone: s.phone,
          address: s.address,
          active: true,
        },
      });
      suppliersCreated += 1;
    }
  }

  let ingredientsCreated = 0;
  for (const ing of SAMPLE_INGREDIENTS) {
    const existing = await prisma.ingredient.findFirst({ where: { name: { equals: ing.name, mode: 'insensitive' } } });
    if (!existing) {
      await prisma.ingredient.create({
        data: {
          name: ing.name,
          unit: ing.unit,
          currentQty: '0.000',
          minQty: ing.minQty,
          avgUnitCost: '0.0000',
          active: true,
        },
      });
      ingredientsCreated += 1;
    }
  }

  console.log(
    `[seedInventory] Complete: suppliersCreated=${suppliersCreated}, ingredientsCreated=${ingredientsCreated}`
  );
}

main()
  .catch((err) => {
    console.error('[seedInventory] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
