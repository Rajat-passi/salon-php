-- Staff login account migration
-- Run this once on an existing database if desired. The add/update staff APIs
-- also auto-create these columns when they are missing.

SET @has_username := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff' AND COLUMN_NAME = 'username'
);
SET @sql := IF(@has_username = 0,
  'ALTER TABLE staff ADD COLUMN username VARCHAR(100) NULL AFTER salon_id',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @has_password := (
  SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS
  WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'staff' AND COLUMN_NAME = 'password'
);
SET @sql := IF(@has_password = 0,
  'ALTER TABLE staff ADD COLUMN password VARCHAR(255) NULL AFTER username',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
