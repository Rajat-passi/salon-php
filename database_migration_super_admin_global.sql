-- Super Admin global salon scope
-- Run once if you want old super_admin rows to visibly have NULL in users.salon_id.
-- The application code is already written to ignore users.salon_id for super_admin,
-- so this SQL is optional and is safe only if super_admin accounts are intended to
-- be global across every salon.

UPDATE users
SET salon_id = NULL
WHERE role = 'super_admin';
