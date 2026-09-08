-- Run this in phpMyAdmin against your existing database.
ALTER TABLE `invoices`
    ADD COLUMN `invoice_code` VARCHAR(50) NULL AFTER `job_cart_id`;
