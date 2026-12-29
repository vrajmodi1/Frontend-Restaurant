-- Phase 1 Additive Migration: Employee Lifecycle Fields & Inventory Foundation
-- Manually reviewed: protected `table_sessions.active_table_id` VIRTUAL GENERATED column and
-- `table_sessions_active_table_id_key` UNIQUE INDEX are intentionally PRESERVED (Prisma 6 drift lines removed).
-- No existing tables, historical records, or foreign keys are dropped or altered destructively.

-- AlterTable (users: joining date, shift, salary, first-login password change, lifecycle status)
ALTER TABLE `users` ADD COLUMN `employment_status` ENUM('ACTIVE', 'SUSPENDED', 'TERMINATED') NOT NULL DEFAULT 'ACTIVE',
    ADD COLUMN `joined_on` DATE NULL,
    ADD COLUMN `must_change_password` BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN `salary` DECIMAL(12, 2) NULL,
    ADD COLUMN `shift` VARCHAR(80) NULL,
    ADD COLUMN `status_reason` TEXT NULL,
    ADD COLUMN `suspended_at` DATETIME(3) NULL,
    ADD COLUMN `terminated_at` DATETIME(3) NULL;

-- CreateTable
CREATE TABLE `ingredients` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(120) NOT NULL,
    `unit` ENUM('g', 'ml', 'piece') NOT NULL,
    `current_qty` DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    `min_qty` DECIMAL(12, 3) NOT NULL DEFAULT 0.000,
    `avg_unit_cost` DECIMAL(12, 4) NOT NULL DEFAULT 0.0000,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `ingredients_name_key`(`name`),
    INDEX `ingredients_active_idx`(`active`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `recipe_items` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `menu_item_id` INTEGER NOT NULL,
    `ingredient_id` INTEGER NOT NULL,
    `quantity` DECIMAL(12, 3) NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `recipe_items_ingredient_id_idx`(`ingredient_id`),
    UNIQUE INDEX `recipe_items_menu_item_id_ingredient_id_key`(`menu_item_id`, `ingredient_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `suppliers` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `name` VARCHAR(150) NOT NULL,
    `phone` VARCHAR(20) NULL,
    `address` TEXT NULL,
    `active` BOOLEAN NOT NULL DEFAULT true,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `suppliers_name_key`(`name`),
    INDEX `suppliers_active_name_idx`(`active`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `purchases` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `supplier_id` INTEGER NOT NULL,
    `ingredient_id` INTEGER NOT NULL,
    `purchased_qty` DECIMAL(12, 3) NOT NULL,
    `remaining_qty` DECIMAL(12, 3) NOT NULL,
    `total_cost` DECIMAL(12, 2) NOT NULL,
    `purchased_on` DATE NOT NULL,
    `expiry_date` DATE NULL,
    `received_by_id` INTEGER NOT NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `purchases_ingredient_id_remaining_qty_expiry_date_purchased__idx`(`ingredient_id`, `remaining_qty`, `expiry_date`, `purchased_on`),
    INDEX `purchases_supplier_id_purchased_on_idx`(`supplier_id`, `purchased_on`),
    INDEX `purchases_received_by_id_idx`(`received_by_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_movements` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `ingredient_id` INTEGER NOT NULL,
    `purchase_id` INTEGER NULL,
    `type` ENUM('PURCHASE', 'ORDER', 'WASTAGE', 'COUNT') NOT NULL,
    `quantity` DECIMAL(12, 3) NOT NULL,
    `unit_cost` DECIMAL(12, 4) NULL,
    `reason` TEXT NULL,
    `order_id` INTEGER NULL,
    `user_id` INTEGER NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_movements_ingredient_id_created_at_idx`(`ingredient_id`, `created_at`),
    INDEX `stock_movements_type_created_at_idx`(`type`, `created_at`),
    INDEX `stock_movements_purchase_id_idx`(`purchase_id`),
    INDEX `stock_movements_order_id_idx`(`order_id`),
    INDEX `stock_movements_user_id_idx`(`user_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateIndex
CREATE INDEX `users_employment_status_role_idx` ON `users`(`employment_status`, `role`);

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_menu_item_id_fkey` FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `recipe_items` ADD CONSTRAINT `recipe_items_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_supplier_id_fkey` FOREIGN KEY (`supplier_id`) REFERENCES `suppliers`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `purchases` ADD CONSTRAINT `purchases_received_by_id_fkey` FOREIGN KEY (`received_by_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_ingredient_id_fkey` FOREIGN KEY (`ingredient_id`) REFERENCES `ingredients`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_purchase_id_fkey` FOREIGN KEY (`purchase_id`) REFERENCES `purchases`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_order_id_fkey` FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
