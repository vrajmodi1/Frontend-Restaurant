-- Preserved MySQL 8.0 VIRTUAL generated column `active_table_id` and unique index
-- `table_sessions_active_table_id_key` on `table_sessions` (Prisma 6.x workaround).

-- AlterTable
ALTER TABLE `dining_tables`
  ADD COLUMN `label` VARCHAR(80) NULL,
  ADD COLUMN `qr_rotated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  ADD COLUMN `qr_token_encrypted` TEXT NULL,
  ADD COLUMN `qr_version` INTEGER NOT NULL DEFAULT 1;
