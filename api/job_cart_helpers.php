<?php

function jcCode($id){
    return "JC-" . str_pad((int)$id, 5, "0", STR_PAD_LEFT);
}

// Ensure the live database has the columns required by the package/GST job-cart
// flow. This makes the ZIP self-healing on InfinityFree instead of relying on
// a separate phpMyAdmin migration step.
function jcEnsureSchema($conn){
    static $done = false;
    if($done) return true;

    $serviceColumns = [
        'qty' => "ADD COLUMN `qty` INT NOT NULL DEFAULT 1",
        'staff_id' => "ADD COLUMN `staff_id` INT NULL",
        'gst_percent' => "ADD COLUMN `gst_percent` DECIMAL(5,2) NOT NULL DEFAULT 0",
        'commission_percent' => "ADD COLUMN `commission_percent` DECIMAL(5,2) NOT NULL DEFAULT 0",
        'package_id' => "ADD COLUMN `package_id` INT NULL"
    ];
    foreach($serviceColumns as $name => $definition){
        $check = mysqli_query($conn, "SHOW COLUMNS FROM `job_cart_services` LIKE '$name'");
        if($check && mysqli_num_rows($check) > 0) continue;
        if(!mysqli_query($conn, "ALTER TABLE `job_cart_services` $definition")) return false;
    }

    $cartColumns = [
        'membership_id' => "ADD COLUMN `membership_id` INT NULL",
        'membership_discount_amount' => "ADD COLUMN `membership_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0"
    ];
    foreach($cartColumns as $name => $definition){
        $check = mysqli_query($conn, "SHOW COLUMNS FROM `job_carts` LIKE '$name'");
        if($check && mysqli_num_rows($check) > 0) continue;
        if(!mysqli_query($conn, "ALTER TABLE `job_carts` $definition")) return false;
    }
    $done = true;
    return true;
}


function jcBackfillPackageLinks($conn, $jobCartId){
    if(!jcEnsureSchema($conn)) return;
    $jobCartId = (int)$jobCartId;

    $cartRes = mysqli_query($conn, "SELECT customer_id, salon_id FROM job_carts WHERE id='$jobCartId' LIMIT 1");
    if(!$cartRes || mysqli_num_rows($cartRes) === 0) return;
    $cart = mysqli_fetch_assoc($cartRes);
    $customerId = (int)$cart['customer_id'];
    $salonId = (int)$cart['salon_id'];

    $rowsRes = mysqli_query($conn, "SELECT id, service_id FROM job_cart_services WHERE job_cart_id='$jobCartId' AND (package_id IS NULL OR package_id=0)");
    if(!$rowsRes || mysqli_num_rows($rowsRes) === 0) return;
    $rows = [];
    while($r = mysqli_fetch_assoc($rowsRes)) $rows[] = $r;
    $count = count($rows);

    $pkgRes = mysqli_query($conn, "
        SELECT cp.id
        FROM customer_packages cp
        INNER JOIN customer_package_services cps ON cps.customer_package_id=cp.id
        WHERE cp.customer_id='$customerId' AND cp.salon_id='$salonId' AND cp.status='ACTIVE'
        GROUP BY cp.id
        HAVING COUNT(DISTINCT cps.service_id)='$count'
        ORDER BY cp.id DESC
    ");
    if(!$pkgRes) return;

    while($pkg = mysqli_fetch_assoc($pkgRes)){
        $pkgId = (int)$pkg['id'];
        $allMatch = true;
        foreach($rows as $r){
            $sid = (int)$r['service_id'];
            $check = mysqli_query($conn, "SELECT id FROM customer_package_services WHERE customer_package_id='$pkgId' AND service_id='$sid' LIMIT 1");
            if(!$check || mysqli_num_rows($check) === 0){ $allMatch = false; break; }
        }
        if(!$allMatch) continue;

        foreach($rows as $r){
            $sid = (int)$r['service_id'];
            $cps = mysqli_query($conn, "SELECT price, gst_percent FROM customer_package_services WHERE customer_package_id='$pkgId' AND service_id='$sid' LIMIT 1");
            if($cps && mysqli_num_rows($cps) > 0){
                $snap = mysqli_fetch_assoc($cps);
                $price = (float)($snap['price'] ?? 0);
                $gst = (float)($snap['gst_percent'] ?? 0);
                mysqli_query($conn, "UPDATE job_cart_services SET package_id='$pkgId', price='$price', gst_percent='$gst' WHERE id='".(int)$r['id']."'");
            }
        }
        break;
    }
}

// Recomputes subtotal / duration for a job cart from its current services and
// writes them back onto the job_carts row. Package-service GST is calculated
// here, so both list and details pages use exactly the same GST-inclusive value.
function jcRecalculate($conn, $jobCartId){
    $jobCartId = (int)$jobCartId;
    jcBackfillPackageLinks($conn, $jobCartId);
    $schemaReady = jcEnsureSchema($conn);

    if($schemaReady){
        $result = mysqli_query($conn, "
            SELECT
                COALESCE(SUM(
                    (
                        CASE
                            WHEN jcs.package_id IS NOT NULL AND cps.price IS NOT NULL AND cps.price > 0
                                THEN cps.price
                            WHEN jcs.package_id IS NOT NULL AND COALESCE(jcs.price, 0) = 0 AND COALESCE(svc.price, 0) > 0
                                THEN svc.price
                            ELSE COALESCE(jcs.price, 0)
                        END
                    )
                    * GREATEST(COALESCE(jcs.qty, 1), 1)
                    * (1 + (
                        CASE
                            WHEN jcs.package_id IS NOT NULL AND cps.gst_percent IS NOT NULL
                                THEN cps.gst_percent
                            ELSE COALESCE(jcs.gst_percent, 0)
                        END
                    ) / 100)
                ), 0) AS subtotal,
                COALESCE(SUM(COALESCE(jcs.duration, 0) * GREATEST(COALESCE(jcs.qty, 1), 1)), 0) AS total_minutes
            FROM job_cart_services jcs
            LEFT JOIN customer_package_services cps
              ON cps.customer_package_id = jcs.package_id
             AND cps.service_id = jcs.service_id
            LEFT JOIN services svc
              ON svc.id = jcs.service_id
            WHERE jcs.job_cart_id='$jobCartId'
        ");
    } else {
        $result = mysqli_query($conn, "
            SELECT COALESCE(SUM(price), 0) AS subtotal,
                   COALESCE(SUM(duration), 0) AS total_minutes
            FROM job_cart_services
            WHERE job_cart_id='$jobCartId'
        ");
    }

    if(!$result) return;
    $row = mysqli_fetch_assoc($result) ?: [];
    $subtotal = round((float)($row['subtotal'] ?? 0), 2);
    $totalMinutes = (int)($row['total_minutes'] ?? 0);

    // Membership is a prepaid wallet/payment source. Do not calculate a
    // percentage discount into the job cart anymore. The full GST-inclusive
    // amount is charged from the membership when the invoice is generated.
    $discountAmount = 0.0;
    mysqli_query($conn, "UPDATE job_carts SET subtotal='$subtotal', total_duration_minutes='$totalMinutes', membership_discount_amount='$discountAmount' WHERE id='$jobCartId'");
}

?>
