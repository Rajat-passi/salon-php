<?php

date_default_timezone_set('Asia/Kolkata');

/*
|--------------------------------------------------------------------------
| Application configuration
|--------------------------------------------------------------------------
| Local defaults are kept for XAMPP. Before uploading to InfinityFree,
| replace the DB_* and SMTP_* values with the values from your hosting panel.
*/

if(!defined('APP_ENV')){
    define('APP_ENV', 'local');
}

if(!defined('APP_DEBUG')){
    define('APP_DEBUG', true);
}

if(!defined('DB_HOST')){
    define('DB_HOST', 'sql113.infinityfree.com');
}

if(!defined('DB_USERNAME')){
    define('DB_USERNAME', 'if0_42415736');
}

if(!defined('DB_PASSWORD')){
    define('DB_PASSWORD', 'salonphp2003');
}

if(!defined('DB_NAME')){
    define('DB_NAME', 'if0_42415736_salon_db');
}

if(!defined('DB_PORT')){
    define('DB_PORT', 3306);
}

if(!defined('DB_CHARSET')){
    define('DB_CHARSET', 'utf8mb4');
}

if(!defined('JWT_ACCESS_SECRET')){
    define('JWT_ACCESS_SECRET', 'change-this-access-secret-before-uploading-to-hosting');
}

if(!defined('JWT_REFRESH_SECRET')){
    define('JWT_REFRESH_SECRET', 'change-this-refresh-secret-before-uploading-to-hosting');
}

if(!defined('SMTP_HOST')){
    define('SMTP_HOST', 'smtp.gmail.com');
}

if(!defined('SMTP_PORT')){
    define('SMTP_PORT', 587);
}

if(!defined('SMTP_USERNAME')){
    define('SMTP_USERNAME', 'buynetic.allshop@gmail.com');
}

if(!defined('SMTP_PASSWORD')){
    define('SMTP_PASSWORD', 'zink lmjt gyyi ywnm');
}

if(!defined('SMTP_FROM_EMAIL')){
    define('SMTP_FROM_EMAIL', 'buynetic.allshop@gmail.com');
}

if(!defined('SMTP_FROM_NAME')){
    define('SMTP_FROM_NAME', 'MIRI OTP');
}

if(!defined('SMTP_SECURE')){
    define('SMTP_SECURE', 'tls');
}