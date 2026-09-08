<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$phone = invEscape($conn, $_GET['phone'] ?? '');

if($phone === ''){
    invResponse(400, ["status" => false, "message" => "Phone number is required"]);
}

$custSql = "SELECT id, name, phone FROM customers WHERE phone='$phone'";
if($salonId !== null){
    $custSql .= " AND salon_id='$salonId'";
}
$custSql .= " LIMIT 1";

$custResult = mysqli_query($conn, $custSql);
if(!$custResult || mysqli_num_rows($custResult) === 0){
    // No matching customer yet - nothing to show, not an error.
    echo json_encode(["status" => true, "customer_found" => false, "data" => []]);
    exit;
}
$customer = mysqli_fetch_assoc($custResult);

// Quick visit/outstanding summary for the Create Job Cart cart panel.
// Derived from existing job_carts / invoices data so no schema changes
// are needed for this part.
$visitsRow = mysqli_fetch_assoc(mysqli_query($conn, "
    SELECT COUNT(*) AS total_visits, MAX(start_time) AS last_visit
    FROM job_carts
    WHERE customer_id='{$customer['id']}'
")) ?: ['total_visits' => 0, 'last_visit' => null];

$outstandingRow = mysqli_fetch_assoc(mysqli_query($conn, "
    SELECT COALESCE(SUM(balance_amount), 0) AS outstanding
    FROM invoices
    WHERE customer_phone='{$customer['phone']}' AND payment_status NOT IN ('PAID', 'CANCELLED')
")) ?: ['outstanding' => 0];

$customerSummary = [
    'total_visits' => (int)$visitsRow['total_visits'],
    'last_visit'   => $visitsRow['last_visit'],
    'outstanding'  => (float)$outstandingRow['outstanding'],
];

membership_ensure_table($conn);
membership_ensure_customer_table($conn);
$activeMembership = membership_get_active_customer($conn, (int)$customer['id'], (int)$salonId);

$pkgSql = "SELECT * FROM customer_packages WHERE customer_id='{$customer['id']}' AND status='ACTIVE' ORDER BY id DESC";
$pkgResult = mysqli_query($conn, $pkgSql);

if(!$pkgResult){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$packages = [];
while($pkg = mysqli_fetch_assoc($pkgResult)){
    $pkg['real_id'] = (int)$pkg['id'];
    $itemsResult = mysqli_query($conn, "SELECT * FROM customer_package_services WHERE customer_package_id='{$pkg['id']}'");
    $items = [];
    while($item = mysqli_fetch_assoc($itemsResult)){
        // Keep the price stored on the package-service snapshot, but also
        // provide a reliable fallback from the current service record.
        // Older package rows may have a NULL/empty price even though the
        // linked service still has a valid price.
        $itemPrice = isset($item['price']) && $item['price'] !== '' && $item['price'] !== null
            ? (float)$item['price']
            : null;
        if(!empty($item['service_id'])){
            $serviceId = (int)$item['service_id'];

            // Fetch the current service record as a fallback for older package
            // snapshots. SELECT * also keeps this compatible with databases
            // where GST is stored as gst_percent, gst or gst_percentage.
            $serviceLookup = mysqli_query($conn, "SELECT * FROM services WHERE id='$serviceId' AND salon_id='$salonId' LIMIT 1");
            if($serviceLookup && mysqli_num_rows($serviceLookup) > 0){
                $serviceRow = mysqli_fetch_assoc($serviceLookup);

                if($itemPrice === null || $itemPrice <= 0){
                    // Some older package rows were saved with 0.00. In that
                    // case use the current service price so Create Job never
                    // renders a package service as a zero-value line.
                    $currentServicePrice = (float)($serviceRow['price'] ?? 0);
                    if($currentServicePrice > 0){
                        $itemPrice = $currentServicePrice;
                    }
                }

                if(empty($item['duration']) && isset($serviceRow['duration'])){
                    $item['duration'] = $serviceRow['duration'];
                }

                // Prefer the GST snapshot saved with the package service.
                // For packages created before the GST snapshot column existed,
                // fall back to the current service GST.
                $gstCandidates = [
                    $item['gst_percent'] ?? null,
                    $item['gst_percentage'] ?? null,
                    $item['gst'] ?? null,
                    $serviceRow['gst_percent'] ?? null,
                    $serviceRow['gst_percentage'] ?? null,
                    $serviceRow['gst'] ?? null
                ];
                $gstValue = 0;
                foreach($gstCandidates as $candidate){
                    if($candidate !== null && $candidate !== ''){
                        $gstValue = max(0, (float)$candidate);
                        break;
                    }
                }
                $item['gst_percent'] = $gstValue;
                $item['service_gst_percent'] = $gstValue;
            }
        }

        if(!isset($item['gst_percent']) || $item['gst_percent'] === '' || $item['gst_percent'] === null){
            $item['gst_percent'] = 0;
        }

        $item['price'] = $itemPrice === null ? 0 : $itemPrice;
        $item['service_price'] = $item['price'];
        $items[] = $item;
    }
    $pkg['services'] = $items;
    $gstInclusiveTotal = 0;
    foreach($items as $it){ $gstInclusiveTotal += (float)$it['price'] * (1 + ((float)($it['gst_percent'] ?? 0) / 100)); }
    $pkg['gst_inclusive_total'] = round($gstInclusiveTotal, 2);
    $packages[] = $pkg;
}

echo json_encode([
    "status" => true,
    "customer_found" => true,
    "customer_id" => (int)$customer['id'],
    "customer_name" => $customer['name'],
    "customer_phone" => $customer['phone'],
    "customer_summary" => $customerSummary,
    "membership" => $activeMembership,
    "data" => $packages
]);

?>
