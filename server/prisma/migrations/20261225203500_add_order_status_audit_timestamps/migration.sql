-- Preserved MySQL 8.0 VIRTUAL generated column `active_table_id` and unique index
-- `table_sessions_active_table_id_key` on `table_sessions` (Prisma 6.x workaround).

-- AlterTable: add actor + timestamp audit fields for kitchen & waiter forward transitions
ALTER TABLE `orders`
  ADD COLUMN `approved_at` DATETIME(3) NULL,
  ADD COLUMN `preparing_by` INTEGER NULL,
  ADD COLUMN `preparing_at` DATETIME(3) NULL,
  ADD COLUMN `ready_by` INTEGER NULL,
  ADD COLUMN `ready_at` DATETIME(3) NULL,
  ADD COLUMN `served_by` INTEGER NULL,
  ADD COLUMN `served_at` DATETIME(3) NULL;

-- AddForeignKey (optional RESTRICT to preserve historical users & orders)
ALTER TABLE `orders` ADD CONSTRAINT `orders_preparing_by_fkey` FOREIGN KEY (`preparing_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_ready_by_fkey` FOREIGN KEY (`ready_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `orders` ADD CONSTRAINT `orders_served_by_fkey` FOREIGN KEY (`served_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

