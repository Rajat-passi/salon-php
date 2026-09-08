-- Create Job Cart / Package Service GST support
-- Run this ONCE in phpMyAdmin against the same database used by this project.
--
-- This adds GST% to the service master and stores a snapshot on each
-- customer package service. Existing rows default to 0 until a GST rate
-- is assigned to the service.

ALTER TABLE `services`
    ADD COLUMN `gst_percent` DECIMAL(5,2) NOT NULL DEFAULT 0;

ALTER TABLE `customer_package_services`
    ADD COLUMN `gst_percent` DECIMAL(5,2) NOT NULL DEFAULT 0;
