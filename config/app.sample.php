<?php

/*
|--------------------------------------------------------------------------
| InfinityFree sample configuration
|--------------------------------------------------------------------------
| Copy these values into config/app.php before upload.
| You will get the exact MySQL values from:
| InfinityFree Client Area -> your hosting account -> Control Panel ->
| MySQL Databases.
*/

define('APP_ENV', 'production');
define('APP_DEBUG', false);

define('DB_HOST', 'sqlXXX.infinityfree.com');
define('DB_USERNAME', 'if0_XXXXXXXX');
define('DB_PASSWORD', 'YOUR_INFINITYFREE_ACCOUNT_PASSWORD');
define('DB_NAME', 'if0_XXXXXXXX_DATABASE_NAME');
define('DB_PORT', 3306);
define('DB_CHARSET', 'utf8mb4');

define('JWT_ACCESS_SECRET', 'replace-with-a-long-random-access-secret');
define('JWT_REFRESH_SECRET', 'replace-with-a-different-long-random-refresh-secret');

define('SMTP_HOST', 'smtp.gmail.com');
define('SMTP_PORT', 587);
define('SMTP_USERNAME', 'your-email@gmail.com');
define('SMTP_PASSWORD', 'your-gmail-app-password');
define('SMTP_FROM_EMAIL', 'your-email@gmail.com');
define('SMTP_FROM_NAME', 'MIRI OTP');
define('SMTP_SECURE', 'tls');

