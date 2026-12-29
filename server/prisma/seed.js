import crypto from 'crypto';
import argon2 from 'argon2';
import dotenv from 'dotenv';
import { PrismaClient } from '../generated/postgresql/index.js';
import { calculateBillTotals } from '../src/utils/billing.js';
import { normalizeNameKey } from '../src/utils/normalize.js';

dotenv.config();

const prisma = new PrismaClient();

// ---------------------------------------------------------------------------
// Deterministic PRNG (Mulberry32) so rerunning seed produces identical records
// ---------------------------------------------------------------------------
function createRng(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

// Convert IST wall-clock components to UTC Date so PostgreSQL stores accurate instant
function istToDate(year, monthIndex, day, hour = 12, minute = 0, second = 0) {
  // IST is UTC+05:30 (no DST)
  const utcMs = Date.UTC(year, monthIndex, day, hour, minute, second) - (5 * 60 + 30) * 60 * 1000;
  return new Date(utcMs);
}

// Returns calendar Date (UTC midnight) representing a YYYY-MM-DD value for @db.Date
function toSqlDate(year, monthIndex, day) {
  return new Date(Date.UTC(year, monthIndex, day, 0, 0, 0));
}

// Anchor date to current IST month (so reports always span the latest 12 months)
function getIstNowParts() {
  const istMs = Date.now() + (5 * 60 + 30) * 60 * 1000;
  const d = new Date(istMs);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth(), // 0-11
    day: d.getUTCDate(),
  };
}

// ---------------------------------------------------------------------------
// Static Seed Definitions — Spice Courtyard (Bengaluru, India)
// ---------------------------------------------------------------------------

const SETTINGS_SEED = {
  restaurantName: 'Spice Courtyard',
  address: '42 Indiranagar 100 Feet Road, HAL 2nd Stage, Bengaluru, Karnataka 560038',
  gstin: '29AABCS1429B1Z5', // DEMO / TEST GSTIN
  fssaiNumber: '11223344005566', // DEMO / TEST FSSAI
  gstRate: '5.00',
  serviceChargeRate: '0.00',
  timings: 'Mon–Sun: 11:30 AM – 11:00 PM IST',
  contactPhone: '+91 80 4123 5678',
  contactEmail: 'hello@spicecourtyard.in',
  policies: [
    'All prices are in INR and exclude applicable GST (5% — CGST 2.5% + SGST 2.5%).',
    'Service charge is optional and is never added without the guest’s explicit consent.',
    'Orders can be cancelled by guests only while in Pending Approval or Waiting status.',
    'Guest name and phone number are collected solely to manage your table session and digital receipt.',
  ].join('\n'),
};

// Development-only staff accounts (documented clearly in README.md)
const STAFF_SEED = [
  {
    name: 'Rajeshwar Rao',
    phone: '9845001001',
    email: 'owner@spicecourtyard.in',
    role: 'OWNER',
    devPassword: 'Owner@Spice2026!',
  },
  {
    name: 'Priya Nair',
    phone: '9845001002',
    email: 'reception@spicecourtyard.in',
    role: 'RECEPTIONIST',
    devPassword: 'Reception@Spice2026!',
  },
  {
    name: 'Vikramaditya Menon',
    phone: '9845001003',
    email: 'chef@spicecourtyard.in',
    role: 'CHEF',
    devPassword: 'Chef@Spice2026!',
  },
  {
    name: 'Karthik Gowda',
    phone: '9845001004',
    email: 'waiter@spicecourtyard.in',
    role: 'WAITER',
    devPassword: 'Waiter@Spice2026!',
  },
];

// 10 Dining Tables with realistic seating capacities and deterministic QR tokens
const TABLES_SEED = [
  { number: 1, seats: 2 },
  { number: 2, seats: 2 },
  { number: 3, seats: 4 },
  { number: 4, seats: 4 },
  { number: 5, seats: 4 },
  { number: 6, seats: 4 },
  { number: 7, seats: 6 },
  { number: 8, seats: 6 },
  { number: 9, seats: 8 },
  { number: 10, seats: 4 },
].map((t) => ({
  ...t,
  qrToken: `spice-table-${String(t.number).padStart(2, '0')}-${sha256(`spice-courtyard-qr-t${t.number}`).slice(0, 16)}`,
}));

// 5 Menu Categories
const CATEGORIES_SEED = [
  {
    name: 'Starters',
    sortOrder: 1,
    description: 'Char-grilled tikkas, crispy bites, and smoky tandoor plates to begin your meal.',
  },
  {
    name: 'Main Course',
    sortOrder: 2,
    description: 'Slow-simmered dals, rich makhani gravies, and aromatic regional curries.',
  },
  {
    name: 'Breads & Rice',
    sortOrder: 3,
    description: 'Clay-oven naans, whole-wheat rotis, fragrant jeera rice, and layered biryani.',
  },
  {
    name: 'Desserts',
    sortOrder: 4,
    description: 'Classic warm and chilled Indian sweets crafted with saffron, khoya, and cardamom.',
  },
  {
    name: 'Beverages',
    sortOrder: 5,
    description: 'Refreshing lassis, coolers, hand-brewed masala chai, and South Indian filter coffee.',
  },
];

// Exactly 25 realistic Indian restaurant dishes (INR prices)
const MENU_ITEMS_SEED = [
  // Starters (6)
  { category: 'Starters', name: 'Paneer Tikka', price: '280.00', isVeg: true, description: 'Char-grilled cottage cheese cubes marinated in hung curd and Kashmiri spices.' },
  { category: 'Starters', name: 'Crispy Corn Pepper', price: '220.00', isVeg: true, description: 'Golden sweet corn tossed with cracked black pepper, curry leaves, and spring onion.' },
  { category: 'Starters', name: 'Hara Bhara Kebab', price: '240.00', isVeg: true, description: 'Pan-seared spinach, green pea, and potato patties served with mint chutney.' },
  { category: 'Starters', name: 'Chicken Tikka', price: '340.00', isVeg: false, description: 'Smoky boneless chicken thighs roasted in the clay tandoor with spiced yogurt.' },
  { category: 'Starters', name: 'Amritsari Fish Fry', price: '390.00', isVeg: false, description: 'Ajwain-scented gram-flour battered river fish fillets fried crisp.' },
  { category: 'Starters', name: 'Mutton Seekh Kebab', price: '440.00', isVeg: false, description: 'Hand-minced spiced lamb skewers finished over glowing charcoal.' },

  // Main Course (7)
  { category: 'Main Course', name: 'Dal Makhani', price: '310.00', isVeg: true, description: 'Black lentils slow-simmered overnight with tomatoes, white butter, and cream.' },
  { category: 'Main Course', name: 'Paneer Butter Masala', price: '340.00', isVeg: true, description: 'Soft paneer cubes in a velvety tomato-cashew gravy finished with kasuri methi.' },
  { category: 'Main Course', name: 'Kadai Vegetable', price: '290.00', isVeg: true, description: 'Seasonal vegetables stir-cooked with roasted coriander, capsicum, and red chillies.' },
  { category: 'Main Course', name: 'Palak Paneer', price: '330.00', isVeg: true, description: 'Fresh spinach puree tempered with garlic and cumin, folded with paneer.' },
  { category: 'Main Course', name: 'Butter Chicken', price: '410.00', isVeg: false, description: 'Tandoori chicken simmered in a rich, mildly spiced makhani tomato sauce.' },
  { category: 'Main Course', name: 'Rogan Josh', price: '480.00', isVeg: false, description: 'Aromatic Kashmiri lamb curry infused with saffron, fennel, and ginger.' },
  { category: 'Main Course', name: 'Goan Prawn Curry', price: '510.00', isVeg: false, description: 'Succulent tiger prawns cooked in tangy kokum and freshly ground coconut gravy.' },

  // Breads & Rice (5)
  { category: 'Breads & Rice', name: 'Butter Naan', price: '65.00', isVeg: true, description: 'Soft leavened tandoori flatbread brushed generously with melted butter.' },
  { category: 'Breads & Rice', name: 'Garlic Naan', price: '80.00', isVeg: true, description: 'Clay-oven naan topped with toasted minced garlic and fresh coriander.' },
  { category: 'Breads & Rice', name: 'Tandoori Roti', price: '45.00', isVeg: true, description: 'Whole-wheat flatbread baked crisp inside the traditional tandoor.' },
  { category: 'Breads & Rice', name: 'Jeera Rice', price: '190.00', isVeg: true, description: 'Fluffy aged basmati rice tempered with ghee and roasted cumin seeds.' },
  { category: 'Breads & Rice', name: 'Hyderabadi Chicken Biryani', price: '380.00', isVeg: false, description: 'Fragrant saffron basmati layered with spiced chicken and served with raita.' },

  // Desserts (3)
  { category: 'Desserts', name: 'Gulab Jamun', price: '140.00', isVeg: true, description: 'Warm khoya dumplings soaked in cardamom and rose-water sugar syrup.' },
  { category: 'Desserts', name: 'Rasmalai', price: '170.00', isVeg: true, description: 'Chilled cottage cheese discs steeped in saffron-pistachio milk.' },
  { category: 'Desserts', name: 'Gajar Ka Halwa', price: '180.00', isVeg: true, description: 'Slow-cooked winter red carrot pudding enriched with khoya and cashews.' },

  // Beverages (4)
  { category: 'Beverages', name: 'Masala Chai', price: '70.00', isVeg: true, description: 'Assam tea brewed with crushed ginger, green cardamom, and fresh milk.' },
  { category: 'Beverages', name: 'Mango Lassi', price: '140.00', isVeg: true, description: 'Thick churned yogurt smoothie blended with ripe Alphonso mango pulp.' },
  { category: 'Beverages', name: 'Fresh Lime Soda', price: '95.00', isVeg: true, description: 'Sparkling chilled limeade available sweet, salted, or mixed.' },
  { category: 'Beverages', name: 'Filter Coffee', price: '85.00', isVeg: true, description: 'Classic South Indian brass-davara decoction coffee with frothed milk.' },
];

const GUEST_NAMES = [
  'Aarav Sharma', 'Ananya Iyer', 'Rohan Kulkarni', 'Divya Reddy', 'Siddharth Mehta',
  'Kavya Joshi', 'Nikhil Verma', 'Sneha Deshmukh', 'Arjun Bhat', 'Meera Krishnan',
  'Vikram Patel', 'Pooja Hegde', 'Karan Malhotra', 'Nandini Rao', 'Aditya Joshi',
  'Ritu Agarwal', 'Suresh Menon', 'Ishita Kapoor', 'Harish Shetty', 'Tanvi Bansal',
];

const FEEDBACK_COMMENTS = [
  'Fantastic butter chicken and warm hospitality! Will definitely return.',
  'QR ordering was smooth and the food arrived piping hot.',
  'Paneer Tikka and Dal Makhani were outstanding. Great ambience.',
  'Quick service even on a busy Saturday evening. Mango lassi was lovely.',
  'Loved the Hyderabadi biryani. Spice level was just right.',
  'Very clean restaurant and polite staff. Filter coffee is a must-try.',
  'Good food overall, slightly busy during dinner rush but worth the wait.',
  'Easy digital bill view and transparent GST breakdown.',
  'Crispy corn pepper and garlic naan were delicious!',
  'Nice family dining experience in Indiranagar.',
];

const DISCOUNT_REASONS = [
  'Loyal regular guest courtesy discount',
  'Corporate lunch group discount',
  'Festive weekend dine-in offer',
  'Service recovery for minor kitchen delay',
];

const ORDER_CANCEL_REASONS = [
  'Guest changed mind before preparation started',
  'Ordered duplicate item by mistake',
  'Guest needed to leave early',
];

const BILL_CANCEL_REASONS = [
  'Re-issued after correcting applied discount',
  'Cancelled due to guest leaving before kitchen preparation',
];

const COOKING_NOTES = [
  'Less spicy please',
  'No onion no garlic',
  'Extra crispy',
  'Serve starters first',
  'Medium spice',
  null, null, null, null,
];

// ---------------------------------------------------------------------------
// Main Seed Execution (Idempotent)
// ---------------------------------------------------------------------------

async function seedSettings() {
  const existing = await prisma.setting.findFirst({ orderBy: { id: 'asc' } });
  if (existing) {
    return existing;
  }
  return prisma.setting.create({ data: SETTINGS_SEED });
}

async function seedUsers() {
  const usersByRole = {};
  for (const staff of STAFF_SEED) {
    const existing = await prisma.user.findUnique({ where: { email: staff.email } });
    if (existing) {
      usersByRole[staff.role] = existing;
      continue;
    }
    const passwordHash = await argon2.hash(staff.devPassword, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });
    const created = await prisma.user.create({
      data: {
        name: staff.name,
        phone: staff.phone,
        email: staff.email,
        passwordHash,
        role: staff.role,
        active: true,
        twoFactorEnabled: false,
      },
    });
    usersByRole[staff.role] = created;
  }
  return usersByRole;
}

async function seedTables() {
  const tables = [];
  for (const t of TABLES_SEED) {
    const row = await prisma.diningTable.upsert({
      where: { number: t.number },
      update: {},
      create: {
        number: t.number,
        seats: t.seats,
        qrToken: t.qrToken,
        active: true,
      },
    });
    tables.push(row);
  }
  return tables;
}

async function seedCategoriesAndMenu() {
  const categoryMap = new Map();
  for (const cat of CATEGORIES_SEED) {
    const nameKey = normalizeNameKey(cat.name);
    const existing = await prisma.category.findUnique({ where: { nameKey } });
    let row;
    if (existing) {
      row = existing.description
        ? existing
        : await prisma.category.update({
            where: { id: existing.id },
            data: { description: cat.description },
          });
    } else {
      row = await prisma.category.create({
        data: {
          name: cat.name,
          nameKey,
          description: cat.description,
          sortOrder: cat.sortOrder,
          active: true,
        },
      });
    }
    categoryMap.set(cat.name, row);
  }

  const menuItems = [];
  for (const item of MENU_ITEMS_SEED) {
    const category = categoryMap.get(item.category);
    const nameKey = normalizeNameKey(item.name);
    const row = await prisma.menuItem.upsert({
      where: {
        categoryId_nameKey: {
          categoryId: category.id,
          nameKey,
        },
      },
      update: {},
      create: {
        categoryId: category.id,
        name: item.name,
        nameKey,
        description: item.description,
        price: item.price,
        isVeg: item.isVeg,
        available: true,
        active: true,
      },
    });
    menuItems.push(row);
  }

  return menuItems;
}

async function seedHistoricalSales({ usersByRole, tables, menuItems, settings }) {
  const waiter = usersByRole.WAITER;
  const receptionist = usersByRole.RECEPTIONIST;
  const owner = usersByRole.OWNER;

  const nowIst = getIstNowParts();
  const gstRate = String(settings.gstRate);

  let createdSessions = 0;
  let skippedSessions = 0;
  let createdAttendance = 0;
  let billSequence = 0;

  // Fixed realistic monthly volume curve (grows steadily with seasonal dips/peaks;
  // ensures exact idempotency across reruns without shared mutable PRNG drift).
  const MONTHLY_SESSION_COUNTS = [27, 27, 29, 30, 34, 32, 34, 36, 34, 35, 40, 32];

  // Generate 12 months ending with the current IST month (monthOffset = -11 .. 0)
  for (let monthOffset = -11; monthOffset <= 0; monthOffset++) {
    const monthSlot = monthOffset + 11; // 0 .. 11
    const dateCalc = new Date(Date.UTC(nowIst.year, nowIst.month + monthOffset, 1));
    const year = dateCalc.getUTCFullYear();
    const monthIndex = dateCalc.getUTCMonth();
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const maxDay = monthOffset === 0 ? Math.max(1, nowIst.day) : daysInMonth;

    // Dedicated per-month PRNG for attendance & session timing
    const monthRng = createRng(20261200 + year * 13 + (monthIndex + 1));

    // 1. Seed waiter attendance for each day up to maxDay (idempotent via unique [userId, date])
    for (let day = 1; day <= maxDay; day++) {
      const sqlDate = toSqlDate(year, monthIndex, day);
      // ~90% attendance rate for the waiter (deterministic per month)
      const isPresent = monthRng() < 0.9 || day === maxDay;
      const existingAtt = await prisma.attendance.findUnique({
        where: { userId_date: { userId: waiter.id, date: sqlDate } },
      });
      if (!existingAtt) {
        await prisma.attendance.create({
          data: {
            userId: waiter.id,
            date: sqlDate,
            status: isPresent ? 'PRESENT' : 'ABSENT',
            markedById: receptionist.id,
            createdAt: istToDate(year, monthIndex, day, 11, 0, 0),
          },
        });
        createdAttendance++;
      }
    }

    // 2. Deterministic monthly session count (390 total across 12 months)
    const sessionsThisMonth = MONTHLY_SESSION_COUNTS[monthSlot];

    // Pre-generate timestamps sorted chronologically so bill numbers are sequential
    const sessionSpecs = [];
    for (let i = 0; i < sessionsThisMonth; i++) {
      const day = randInt(monthRng, 1, maxDay);
      const isLunch = monthRng() < 0.42;
      const hour = isLunch ? randInt(monthRng, 12, 14) : randInt(monthRng, 19, 22);
      const minute = randInt(monthRng, 0, 55);
      sessionSpecs.push({ day, hour, minute });
    }
    sessionSpecs.sort((a, b) => a.day - b.day || a.hour - b.hour || a.minute - b.minute);

    for (let idx = 0; idx < sessionSpecs.length; idx++) {
      billSequence++;
      const spec = sessionSpecs[idx];
      const monthStr = String(monthIndex + 1).padStart(2, '0');
      const seedKey = `seed-session-${year}${monthStr}-${String(idx + 1).padStart(3, '0')}`;
      const sessionTokenHash = sha256(seedKey);
      const billNumber = `INV-${year}-${String(billSequence).padStart(4, '0')}`;

      // Dedicated per-session PRNG so skipping an existing record never shifts subsequent records
      const rng = createRng(year * 100000 + (monthIndex + 1) * 1000 + (idx + 1));

      // Idempotency check: skip entire sitting if session or bill number already exists
      const [existingSession, existingBill] = await Promise.all([
        prisma.tableSession.findUnique({ where: { sessionTokenHash } }),
        prisma.bill.findUnique({ where: { billNumber } }),
      ]);
      if (existingSession || existingBill) {
        skippedSessions++;
        continue;
      }

      const table = tables[randInt(rng, 0, tables.length - 1)];
      const guestName = pick(rng, GUEST_NAMES);
      const guestPhone = `9${String(randInt(rng, 100000000, 999999999))}`;
      const openedAt = istToDate(year, monthIndex, spec.day, spec.hour, spec.minute, 0);
      const stayMinutes = randInt(rng, 35, 85);
      const closedAt = new Date(openedAt.getTime() + stayMinutes * 60 * 1000);

      // Select 2–5 distinct dishes per session
      const dishCount = randInt(rng, 2, 5);
      const chosenIndices = new Set();
      while (chosenIndices.size < dishCount) {
        chosenIndices.add(randInt(rng, 0, menuItems.length - 1));
      }
      const orderLines = [...chosenIndices].map((mi) => ({
        menuItem: menuItems[mi],
        quantity: randInt(rng, 1, 3),
        notes: pick(rng, COOKING_NOTES),
      }));

      // ~4% of sessions get a cancelled bill for realistic reporting tests
      const isCancelledBill = rng() < 0.04;
      // ~12% of bills get a small discount with reason
      const hasDiscount = !isCancelledBill && rng() < 0.12;
      const discountAmount = hasDiscount ? `${randInt(rng, 50, 150)}.00` : '0.00';
      const discountReason = hasDiscount ? pick(rng, DISCOUNT_REASONS) : null;

      // Split into 1 or 2 orders (subsequent order mimics real add-more-to-same-bill flow)
      const splitOrders = orderLines.length >= 4 && rng() < 0.35;
      const firstBatch = splitOrders ? orderLines.slice(0, 2) : orderLines;
      const secondBatch = splitOrders ? orderLines.slice(2) : [];

      const activeItems = orderLines.map((line) => ({
        unitPrice: String(line.menuItem.price),
        quantity: line.quantity,
        taxRate: gstRate,
      }));

      // Ensure discount never exceeds subtotal
      const rawSubtotal = activeItems.reduce(
        (acc, it) => acc + Math.round(Number(it.unitPrice) * 100) * it.quantity,
        0
      );
      const safeDiscount = Number(discountAmount) * 100 < rawSubtotal ? discountAmount : '0.00';
      const safeDiscountReason = safeDiscount !== '0.00' ? discountReason : null;

      // Calculate exact totals using server-side integer-paise calculator
      const totals = calculateBillTotals({
        items: activeItems,
        discount: safeDiscount,
        gstRate,
        serviceChargeRate: '0.00',
        serviceChargeAccepted: false,
      });

      const billCancelReason = isCancelledBill ? pick(rng, BILL_CANCEL_REASONS) : null;
      const receivedBy = rng() < 0.7 ? waiter : receptionist;
      const leaveFeedback = !isCancelledBill && rng() < 0.42;
      const feedbackRating = rng() < 0.55 ? 5 : rng() < 0.85 ? 4 : rng() < 0.96 ? 3 : 2;

      await prisma.$transaction(async (tx) => {
        const session = await tx.tableSession.create({
          data: {
            tableId: table.id,
            waiterId: waiter.id,
            guestName,
            guestPhone,
            sessionTokenHash,
            status: 'CLOSED',
            closedAt,
            createdAt: openedAt,
          },
        });

        const order1 = await tx.order.create({
          data: {
            sessionId: session.id,
            status: isCancelledBill ? 'CANCELLED' : 'SERVED',
            notes: pick(rng, COOKING_NOTES),
            approvedById: rng() < 0.75 ? waiter.id : receptionist.id,
            cancelReason: isCancelledBill ? pick(rng, ORDER_CANCEL_REASONS) : null,
            createdAt: new Date(openedAt.getTime() + 2 * 60 * 1000),
          },
        });

        for (const line of firstBatch) {
          await tx.orderItem.create({
            data: {
              orderId: order1.id,
              menuItemId: line.menuItem.id,
              name: line.menuItem.name,
              unitPrice: line.menuItem.price,
              taxRate: gstRate,
              quantity: line.quantity,
              notes: line.notes,
              createdAt: order1.createdAt,
            },
          });
        }

        if (secondBatch.length > 0) {
          const order2 = await tx.order.create({
            data: {
              sessionId: session.id,
              status: isCancelledBill ? 'CANCELLED' : 'SERVED',
              notes: null,
              approvedById: waiter.id,
              cancelReason: isCancelledBill ? pick(rng, ORDER_CANCEL_REASONS) : null,
              createdAt: new Date(openedAt.getTime() + 18 * 60 * 1000),
            },
          });

          for (const line of secondBatch) {
            await tx.orderItem.create({
              data: {
                orderId: order2.id,
                menuItemId: line.menuItem.id,
                name: line.menuItem.name,
                unitPrice: line.menuItem.price,
                taxRate: gstRate,
                quantity: line.quantity,
                notes: line.notes,
                createdAt: order2.createdAt,
              },
            });
          }
        }

        const billCreatedAt = new Date(closedAt.getTime() - 5 * 60 * 1000);
        const bill = await tx.bill.create({
          data: {
            sessionId: session.id,
            billNumber,
            subtotal: totals.subtotal,
            discount: totals.discount,
            discountReason: safeDiscountReason,
            serviceCharge: totals.serviceCharge,
            serviceChargeAccepted: false,
            cgst: totals.cgst,
            sgst: totals.sgst,
            total: totals.total,
            status: isCancelledBill ? 'CANCELLED' : 'PAID',
            cancelReason: billCancelReason,
            createdAt: billCreatedAt,
          },
        });

        if (!isCancelledBill) {
          await tx.payment.create({
            data: {
              billId: bill.id,
              method: 'CASH',
              amount: totals.total,
              receivedById: receivedBy.id,
              createdAt: closedAt,
            },
          });
        } else {
          await tx.auditLog.create({
            data: {
              userId: receptionist.id,
              action: 'BILL_CANCELLED',
              entity: 'bills',
              entityId: String(bill.id),
              oldValue: { status: 'PENDING', total: totals.total },
              newValue: { status: 'CANCELLED', cancelReason: billCancelReason },
              ipAddress: '127.0.0.1',
              createdAt: closedAt,
            },
          });
        }

        if (safeDiscountReason) {
          await tx.auditLog.create({
            data: {
              userId: receptionist.id,
              action: 'DISCOUNT_APPLIED',
              entity: 'bills',
              entityId: String(bill.id),
              oldValue: { discount: '0.00' },
              newValue: { discount: totals.discount, reason: safeDiscountReason },
              ipAddress: '127.0.0.1',
              createdAt: billCreatedAt,
            },
          });
        }

        if (leaveFeedback) {
          await tx.feedback.create({
            data: {
              sessionId: session.id,
              rating: feedbackRating,
              comment: pick(rng, FEEDBACK_COMMENTS),
              createdAt: new Date(closedAt.getTime() + 2 * 60 * 1000),
            },
          });
        }
      });

      createdSessions++;
    }
  }

  // Ensure initial system audit log exists exactly once
  const existingInitLog = await prisma.auditLog.findFirst({
    where: { action: 'SEED_INITIALIZED', entity: 'settings' },
  });
  if (!existingInitLog) {
    await prisma.auditLog.create({
      data: {
        userId: owner.id,
        action: 'SEED_INITIALIZED',
        entity: 'settings',
        entityId: String(settings.id),
        newValue: {
          restaurantName: settings.restaurantName,
          gstRate: String(settings.gstRate),
          serviceChargeRate: String(settings.serviceChargeRate),
          currency: 'INR',
        },
        ipAddress: '127.0.0.1',
      },
    });
  }

  return { createdSessions, skippedSessions, createdAttendance };
}

async function main() {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') {
    throw new Error('Refusing to run seed script in production. Set ALLOW_PRODUCTION_SEED=true only if intentional.');
  }
  console.log('Starting idempotent seed for Spice Courtyard (PostgreSQL)...');

  const settings = await seedSettings();
  const usersByRole = await seedUsers();
  const tables = await seedTables();
  const menuItems = await seedCategoriesAndMenu();
  const history = await seedHistoricalSales({ usersByRole, tables, menuItems, settings });

  const [
    usersCount,
    tablesCount,
    sessionsCount,
    categoriesCount,
    menuItemsCount,
    ordersCount,
    orderItemsCount,
    billsCount,
    paymentsCount,
    attendanceCount,
    feedbackCount,
    settingsCount,
    auditLogsCount,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.diningTable.count(),
    prisma.tableSession.count(),
    prisma.category.count(),
    prisma.menuItem.count(),
    prisma.order.count(),
    prisma.orderItem.count(),
    prisma.bill.count(),
    prisma.payment.count(),
    prisma.attendance.count(),
    prisma.feedback.count(),
    prisma.setting.count(),
    prisma.auditLog.count(),
  ]);

  console.log(`Seed complete! New sessions: ${history.createdSessions}, skipped existing: ${history.skippedSessions}, new attendance: ${history.createdAttendance}`);
  console.table([
    { table: 'users', count: usersCount },
    { table: 'dining_tables', count: tablesCount },
    { table: 'table_sessions', count: sessionsCount },
    { table: 'categories', count: categoriesCount },
    { table: 'menu_items', count: menuItemsCount },
    { table: 'orders', count: ordersCount },
    { table: 'order_items', count: orderItemsCount },
    { table: 'bills', count: billsCount },
    { table: 'payments', count: paymentsCount },
    { table: 'attendance', count: attendanceCount },
    { table: 'feedback', count: feedbackCount },
    { table: 'settings', count: settingsCount },
    { table: 'audit_logs', count: auditLogsCount },
  ]);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

