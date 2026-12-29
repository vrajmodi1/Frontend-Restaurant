-- Phase 8: Add attendance check-in/out times and correction audit metadata.
-- Intentionally preserves table_sessions.active_table_id VIRTUAL generated column & unique index.

ALTER TABLE `attendance`
  ADD COLUMN `check_in_at` DATETIME(3) NULL AFTER `status`,
  ADD COLUMN `check_out_at` DATETIME(3) NULL AFTER `check_in_at`,
  ADD COLUMN `correction_reason` TEXT NULL AFTER `check_out_at`,
  ADD COLUMN `updated_by` INT NULL AFTER `marked_by`;

CREATE INDEX `attendance_updated_by_idx` ON `attendance`(`updated_by`);

ALTER TABLE `attendance`
  ADD CONSTRAINT `attendance_updated_by_fkey`
  FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`)
  ON DELETE RESTRICT ON UPDATE CASCADE;

