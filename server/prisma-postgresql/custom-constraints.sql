-- ============================================================================
-- Custom PostgreSQL Constraints, Collations, Functional Indexes & RLS
-- Spice Courtyard — Restaurant Management System (Supabase PostgreSQL 17)
-- ============================================================================

-- 1. Idempotent ICU collation matching MySQL utf8mb4_unicode_ci
--    (case-insensitive and accent-insensitive). Applied ONLY to dedicated
--    normalized key columns (never to columns queried with LIKE/ILIKE/startsWith).
CREATE COLLATION IF NOT EXISTS "public"."app_case_accent_insensitive" (
  provider = icu,
  locale = 'und-u-ks-level1',
  deterministic = false
);

-- 2. Preserve MySQL business rule:
--    At most one non-CLOSED session per dining table.
CREATE UNIQUE INDEX IF NOT EXISTS "table_sessions_active_table_id_key"
ON "public"."table_sessions" ("table_id")
WHERE "status" <> 'CLOSED';

-- 3. Case-insensitive and accent-insensitive uniqueness on normalized keys.
--    Display columns (`name`) remain deterministic so LIKE/ILIKE/contains work.
ALTER TABLE "public"."categories"
ALTER COLUMN "name_key"
TYPE VARCHAR(100)
COLLATE "public"."app_case_accent_insensitive";

ALTER TABLE "public"."menu_items"
ALTER COLUMN "name_key"
TYPE VARCHAR(150)
COLLATE "public"."app_case_accent_insensitive";

-- 4. Functional case-insensitive unique indexes preserving original display values
--    and keeping base columns deterministic for pattern matching (startsWith/contains).
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_lower_key"
ON "public"."users" (LOWER("email"));

CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_lower_key"
ON "public"."users" (LOWER("phone"));

CREATE UNIQUE INDEX IF NOT EXISTS "dining_tables_qr_token_lower_key"
ON "public"."dining_tables" (LOWER("qr_token"));

CREATE UNIQUE INDEX IF NOT EXISTS "bills_bill_number_lower_key"
ON "public"."bills" (LOWER("bill_number"));

CREATE UNIQUE INDEX IF NOT EXISTS "orders_session_id_idempotency_key_lower_key"
ON "public"."orders" ("session_id", LOWER("idempotency_key"));

CREATE UNIQUE INDEX IF NOT EXISTS "payments_idempotency_key_lower_key"
ON "public"."payments" (LOWER("idempotency_key"));

CREATE UNIQUE INDEX IF NOT EXISTS "payments_reference_number_lower_key"
ON "public"."payments" (LOWER("reference_number"));

CREATE UNIQUE INDEX IF NOT EXISTS "refresh_tokens_token_hash_lower_key"
ON "public"."refresh_tokens" (LOWER("token_hash"));

CREATE UNIQUE INDEX IF NOT EXISTS "table_sessions_session_token_hash_lower_key"
ON "public"."table_sessions" (LOWER("session_token_hash"));

CREATE UNIQUE INDEX IF NOT EXISTS "ingredients_name_lower_key"
ON "public"."ingredients" (LOWER("name"));

CREATE UNIQUE INDEX IF NOT EXISTS "suppliers_name_lower_key"
ON "public"."suppliers" (LOWER("name"));

-- 5. Defense-in-depth for Supabase Data API exposure:
--    Enable Row Level Security (RLS) on all public application tables with no
--    permissive anon/authenticated policies. The Express + Prisma backend connects
--    with the database owner role (`postgres`, rolbypassrls = true).
ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."dining_tables" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."table_sessions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."categories" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."orders" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."order_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."bills" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."attendance" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."feedback" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."audit_logs" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."refresh_tokens" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."ingredients" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."recipe_items" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."suppliers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."purchases" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."stock_movements" ENABLE ROW LEVEL SECURITY;
