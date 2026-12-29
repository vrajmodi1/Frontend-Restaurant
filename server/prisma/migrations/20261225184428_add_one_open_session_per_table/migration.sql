-- Enforce business rule: at most one non-CLOSED session (OPEN or BILL_REQUESTED) per dining table.
-- Uses a VIRTUAL generated column + UNIQUE index in MySQL 8.0 (allows multiple NULLs for CLOSED sessions
-- and avoids MySQL ERROR 3109 on STORED columns whose base column uses ON UPDATE CASCADE).
ALTER TABLE `table_sessions`
  ADD COLUMN `active_table_id` INT
  GENERATED ALWAYS AS (
    CASE WHEN `status` <> 'CLOSED' THEN `table_id` ELSE NULL END
  ) VIRTUAL,
  ADD UNIQUE INDEX `table_sessions_active_table_id_key`(`active_table_id`);
