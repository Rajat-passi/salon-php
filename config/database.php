<?php

require_once __DIR__ . "/app.php";

mysqli_report(MYSQLI_REPORT_OFF);

$conn = mysqli_connect(
    DB_HOST,
    DB_USERNAME,
    DB_PASSWORD,
    DB_NAME,
    (int) DB_PORT
);

if(!$conn){
    if(defined('APP_DEBUG') && APP_DEBUG){
        die("Database connection failed: " . mysqli_connect_error());
    }

    die("Database connection failed. Please check config/app.php.");
}

mysqli_set_charset($conn, DB_CHARSET);

// Make sure every timestamp the database generates (invoice_date,
// created_at, NOW(), CURRENT_TIMESTAMP, etc.) is in Indian Standard Time,
// not whatever timezone the MySQL server itself defaults to (usually UTC
// on shared hosting like InfinityFree).
mysqli_query($conn, "SET time_zone = '+05:30'");
