-- Preserved MySQL 8.0 VIRTUAL generated column `active_table_id` and unique index
-- `table_sessions_active_table_id_key` on `table_sessions` (Prisma 6.x workaround).

-- AlterTable
ALTER TABLE `orders`
  ADD COLUMN `idempotency_key` VARCHAR(128) NULL;

-- CreateIndex (MySQL allows multiple NULLs so all existing historical orders stay valid)
CREATE UNIQUE INDEX `orders_session_id_idempotency_key_key` ON `orders`(`session_id`, `idempotency_key`);

