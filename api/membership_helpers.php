<?php
function membership_ensure_table($conn) {
    $sql = "CREATE TABLE IF NOT EXISTS memberships (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        salon_id INT UNSIGNED NOT NULL,
        name VARCHAR(150) NOT NULL,
        weekday_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
        weekend_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
        duration_days INT NOT NULL DEFAULT 0,
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        initial_points DECIMAL(12,2) NOT NULL DEFAULT 0,
        point_value DECIMAL(12,2) NOT NULL DEFAULT 0,
        point_duration_days INT NOT NULL DEFAULT 0,
        max_discount DECIMAL(12,2) NOT NULL DEFAULT 0,
        min_bill_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        interval_days INT NOT NULL DEFAULT 0,
        membership_type VARCHAR(50) NOT NULL DEFAULT 'Paid',
        discount_type VARCHAR(50) NOT NULL DEFAULT 'Percentage',
        status TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id), KEY idx_memberships_salon (salon_id), KEY idx_memberships_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
    return mysqli_query($conn, $sql);
}

function membership_ensure_customer_table($conn) {
    $sql = "CREATE TABLE IF NOT EXISTS customer_memberships (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        salon_id INT UNSIGNED NOT NULL,
        customer_id INT UNSIGNED NOT NULL,
        membership_id INT UNSIGNED NOT NULL,
        membership_name VARCHAR(150) NOT NULL,
        weekday_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
        weekend_discount DECIMAL(6,2) NOT NULL DEFAULT 0,
        duration_days INT NOT NULL DEFAULT 0,
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        balance_amount DECIMAL(12,2) NULL DEFAULT NULL,
        used_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        max_discount DECIMAL(12,2) NOT NULL DEFAULT 0,
        min_bill_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        interval_days INT NOT NULL DEFAULT 0,
        discount_type VARCHAR(50) NOT NULL DEFAULT 'Percentage',
        started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        expires_at DATETIME NULL,
        status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
        initial_points DECIMAL(12,2) NOT NULL DEFAULT 0,
        points_balance DECIMAL(12,2) NOT NULL DEFAULT 0,
        last_used_at DATETIME NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_customer_memberships_customer (customer_id),
        KEY idx_customer_memberships_salon (salon_id),
        KEY idx_customer_memberships_status (status)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
    $ok = mysqli_query($conn, $sql);
    // Shared-hosting self-heal: older customer_memberships tables may not have
    // the prepaid membership wallet columns yet. Add them without requiring a
    // manual phpMyAdmin migration.
    $walletColumns = [
        'balance_amount' => "ADD COLUMN `balance_amount` DECIMAL(12,2) NULL DEFAULT NULL",
        'used_amount' => "ADD COLUMN `used_amount` DECIMAL(12,2) NOT NULL DEFAULT 0"
    ];
    foreach($walletColumns as $name => $definition){
        $check = mysqli_query($conn, "SHOW COLUMNS FROM `customer_memberships` LIKE '$name'");
        if($check && mysqli_num_rows($check) > 0) continue;
        mysqli_query($conn, "ALTER TABLE `customer_memberships` $definition");
    }
    // Existing memberships were created before the wallet feature. Their
    // starting balance is their original membership amount. Never overwrite a
    // balance that has already been consumed.
    mysqli_query($conn, "UPDATE customer_memberships SET balance_amount=amount WHERE balance_amount IS NULL");
    return $ok;
}

function membership_ensure_wallet_transaction_table($conn) {
    $sql = "CREATE TABLE IF NOT EXISTS membership_transactions (
        id INT UNSIGNED NOT NULL AUTO_INCREMENT,
        salon_id INT UNSIGNED NOT NULL,
        customer_membership_id INT UNSIGNED NOT NULL,
        customer_id INT UNSIGNED NOT NULL,
        job_cart_id INT UNSIGNED NULL,
        invoice_id INT UNSIGNED NULL,
        transaction_type VARCHAR(30) NOT NULL DEFAULT 'DEBIT',
        amount DECIMAL(12,2) NOT NULL DEFAULT 0,
        balance_before DECIMAL(12,2) NOT NULL DEFAULT 0,
        balance_after DECIMAL(12,2) NOT NULL DEFAULT 0,
        note VARCHAR(255) NULL,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (id),
        KEY idx_membership_tx_customer (customer_id),
        KEY idx_membership_tx_membership (customer_membership_id),
        KEY idx_membership_tx_job (job_cart_id),
        KEY idx_membership_tx_invoice (invoice_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci";
    return mysqli_query($conn, $sql);
}

function membership_salon_id($decodedToken, $data=null) {
    $tokenSalon = isset($decodedToken->salon_id) ? (int)$decodedToken->salon_id : 0;
    $requested = is_array($data) && isset($data['salon_id']) ? (int)$data['salon_id'] : 0;
    if (isset($decodedToken->role) && $decodedToken->role === 'super_admin' && $requested > 0) return $requested;
    return $tokenSalon > 0 ? $tokenSalon : $requested;
}
function membership_num($v) { return max(0, (float)$v); }

function membership_get_active_customer($conn, $customerId, $salonId) {
    membership_ensure_customer_table($conn);
    $customerId = (int)$customerId; $salonId = (int)$salonId;
    if ($customerId <= 0 || $salonId <= 0) return null;
    $sql = "SELECT cm.*, m.status AS plan_status
            FROM customer_memberships cm
            LEFT JOIN memberships m ON m.id=cm.membership_id AND m.salon_id=cm.salon_id
            WHERE cm.customer_id='$customerId' AND cm.salon_id='$salonId'
              AND cm.status='ACTIVE'
              AND (cm.expires_at IS NULL OR cm.expires_at >= NOW())
              AND COALESCE(m.status,1)=1
            ORDER BY cm.id DESC LIMIT 1";
    $r = mysqli_query($conn, $sql);
    if (!$r || mysqli_num_rows($r) === 0) return null;
    return mysqli_fetch_assoc($r) ?: null;
}

function membership_discount_for($membership, $baseAmount, $dateTime=null) {
    $baseAmount = max(0, (float)$baseAmount);
    if (!$membership || $baseAmount <= 0) return ['amount'=>0.0,'rate'=>0.0,'mode'=>'Percentage'];
    $ts = $dateTime ? strtotime($dateTime) : time();
    if (!$ts) $ts = time();
    $day = (int)date('N', $ts);
    $isWeekend = $day >= 6;
    $raw = $isWeekend ? (float)$membership['weekend_discount'] : (float)$membership['weekday_discount'];
    $type = (string)($membership['discount_type'] ?? 'Percentage');
    $minBill = max(0, (float)($membership['min_bill_amount'] ?? 0));
    if ($baseAmount < $minBill) return ['amount'=>0.0,'rate'=>0.0,'mode'=>$type,'reason'=>'minimum bill not reached'];
    $maxDiscount = max(0, (float)($membership['max_discount'] ?? 0));
    if (strcasecmp($type, 'Fixed') === 0 || strcasecmp($type, 'Flat') === 0) {
        $discount = min($baseAmount, max(0, $raw));
        if ($maxDiscount > 0) $discount = min($discount, $maxDiscount);
        return ['amount'=>round($discount,2),'rate'=>0.0,'mode'=>'Fixed'];
    }
    $rate = min(100, max(0, $raw));
    $discount = $baseAmount * $rate / 100;
    if ($maxDiscount > 0) $discount = min($discount, $maxDiscount);
    return ['amount'=>round(min($baseAmount,$discount),2),'rate'=>$rate,'mode'=>'Percentage'];
}
?>
