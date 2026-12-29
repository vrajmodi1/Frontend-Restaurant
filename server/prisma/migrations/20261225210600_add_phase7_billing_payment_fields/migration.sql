-- Preserved MySQL 8.0 VIRTUAL generated column `active_table_id` and unique index
-- `table_sessions_active_table_id_key` on `table_sessions` (Prisma 6.x workaround).

-- AlterTable: table_sessions (record who closed the session)
ALTER TABLE `table_sessions`
  ADD COLUMN `closed_by` INTEGER NULL;

-- AlterTable: bills (snapshot applied GST rate & record who generated the bill)
ALTER TABLE `bills`
  ADD COLUMN `gst_rate` DECIMAL(5, 2) NOT NULL DEFAULT 5.00,
  ADD COLUMN `generated_by` INTEGER NULL;

-- AlterTable: payments (cash tendered, change returned, unique reference & idempotency key)
ALTER TABLE `payments`
  ADD COLUMN `amount_received` DECIMAL(12, 2) NULL,
  ADD COLUMN `change_returned` DECIMAL(12, 2) NULL DEFAULT 0.00,
  ADD COLUMN `reference_number` VARCHAR(64) NULL,
  ADD COLUMN `idempotency_key` VARCHAR(128) NULL;

-- AlterTable: feedback (link feedback directly to bill as well as session)
ALTER TABLE `feedback`
  ADD COLUMN `bill_id` INTEGER NULL;

-- CreateIndex (MySQL allows multiple NULLs so all existing historical records stay valid)
CREATE UNIQUE INDEX `payments_reference_number_key` ON `payments`(`reference_number`);
CREATE UNIQUE INDEX `payments_idempotency_key_key` ON `payments`(`idempotency_key`);
CREATE UNIQUE INDEX `feedback_bill_id_key` ON `feedback`(`bill_id`);

-- AddForeignKey
ALTER TABLE `table_sessions` ADD CONSTRAINT `table_sessions_closed_by_fkey` FOREIGN KEY (`closed_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `bills` ADD CONSTRAINT `bills_generated_by_fkey` FOREIGN KEY (`generated_by`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE `feedback` ADD CONSTRAINT `feedback_bill_id_fkey` FOREIGN KEY (`bill_id`) REFERENCES `bills`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

