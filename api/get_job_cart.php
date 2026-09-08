<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("job_cart_helpers.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);
$id = (int)($_GET['id'] ?? 0);

if($id <= 0){
    invResponse(400, ["status" => false, "message" => "Valid ID is required"]);
}

$sql = "SELECT jc.*, c.name AS customer_name, c.phone AS customer_phone,
        b.name AS branch_name, s.staff_name AS staff_name
        FROM job_carts jc
        LEFT JOIN customers c ON c.id = jc.customer_id
        LEFT JOIN branches b ON b.id = jc.branch_id
        LEFT JOIN staff s ON s.id = jc.staff_id
        WHERE jc.id='$id'";

if($salonId !== null){
    $sql .= " AND jc.salon_id='$salonId'";
}

if($branchId !== null){
    $sql .= " AND jc.branch_id='$branchId'";
}

$result = mysqli_query($conn, $sql);

if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Job cart not found"]);
}

$cart = mysqli_fetch_assoc($result);

// Refresh the persisted subtotal so package-only carts created before this
// fix also show the package amount on the details page.
jcRecalculate($conn, (int)$cart['id']);
$freshCart = mysqli_query($conn, "SELECT subtotal, total_duration_minutes FROM job_carts WHERE id='".(int)$cart['id']."' LIMIT 1");
if($freshCart && mysqli_num_rows($freshCart) > 0){
    $fresh = mysqli_fetch_assoc($freshCart);
    $cart['subtotal'] = (float)$fresh['subtotal'];
    $cart['total_duration_minutes'] = (int)$fresh['total_duration_minutes'];
}
$cart['real_id'] = (int)$cart['id'];

membership_ensure_table($conn);
membership_ensure_customer_table($conn);
$cartMembership = null;
if (!empty($cart['membership_id'])) {
    $mr = mysqli_query($conn, "SELECT * FROM customer_memberships WHERE id='".(int)$cart['membership_id']."' AND customer_id='".(int)$cart['customer_id']."' AND salon_id='".(int)$cart['salon_id']."' LIMIT 1");
    if ($mr && mysqli_num_rows($mr) > 0) $cartMembership = mysqli_fetch_assoc($mr);
}
$cart['membership'] = $cartMembership;
$cart['membership_discount_amount'] = (float)($cart['membership_discount_amount'] ?? 0);

$itemsResult = mysqli_query($conn, "
    SELECT jcs.*,
           st.staff_name AS staff_name,
           cps.price AS package_service_price,
           cps.gst_percent AS package_service_gst,
           svc.price AS current_service_price,
           svc.gst_percent AS current_service_gst
    FROM job_cart_services jcs
    LEFT JOIN staff st ON st.id = jcs.staff_id
    LEFT JOIN customer_package_services cps
      ON cps.customer_package_id = jcs.package_id
     AND cps.service_id = jcs.service_id
    LEFT JOIN services svc ON svc.id = jcs.service_id
    WHERE jcs.job_cart_id='$id'
    ORDER BY jcs.created_at ASC
");
if(!$itemsResult){
    // Falls back gracefully if database_migration_job_cart_services.sql
    // hasn't been run yet on this database (no staff_id column yet).
    $itemsResult = mysqli_query($conn, "SELECT * FROM job_cart_services WHERE job_cart_id='$id' ORDER BY created_at ASC");
}
$items = [];
while($item = mysqli_fetch_assoc($itemsResult)){
    $rawPrice = (float)($item['price'] ?? 0);
    $displayPrice = $rawPrice;
    if(!empty($item['package_id']) && abs($rawPrice) < 0.00001){
        if($item['package_service_price'] !== null && (float)$item['package_service_price'] > 0){
            $displayPrice = (float)$item['package_service_price'];
        } elseif(isset($item['current_service_price']) && (float)$item['current_service_price'] > 0){
            $displayPrice = (float)$item['current_service_price'];
        }
    }

    $rawGst = isset($item['gst_percent']) ? (float)$item['gst_percent'] : 0;
    $displayGst = $rawGst;
    if(!empty($item['package_id']) && abs($rawGst) < 0.00001){
        if($item['package_service_gst'] !== null){
            $displayGst = (float)$item['package_service_gst'];
        } elseif(isset($item['current_service_gst'])){
            $displayGst = (float)$item['current_service_gst'];
        }
    }

    $qty = isset($item['qty']) ? max(1, (int)$item['qty']) : 1;
    $item['display_price'] = $displayPrice;
    $item['display_gst_percent'] = $displayGst;
    // Normalize the GST value returned to the View Job Cart page. This keeps
    // package GST visible even when older rows stored 0 in job_cart_services.
    $item['gst_percent'] = $displayGst;
    $item['display_line_total'] = $displayPrice * $qty * (1 + ($displayGst / 100));
    $item['real_id'] = (int)$item['id'];
    $items[] = $item;
}
$cart['services'] = $items;

// Always expose a GST-inclusive cart total to the details page.
$inclusiveTotal = 0;
foreach($items as $it){ $inclusiveTotal += (float)($it['display_line_total'] ?? 0); }
if($inclusiveTotal > 0){ $cart['subtotal'] = round($inclusiveTotal, 2); }


// Packages this customer has saved (from the "Save as Package" button on the
// Create Job Cart page), so staff can see/redeem them from the job cart too.
$packagesResult = mysqli_query($conn, "
    SELECT * FROM customer_packages
    WHERE customer_id='{$cart['customer_id']}' AND salon_id='{$cart['salon_id']}'
    ORDER BY created_at DESC
");
$packages = [];
if($packagesResult){
    while($pkg = mysqli_fetch_assoc($packagesResult)){
        $pkg['real_id'] = (int)$pkg['id'];
        $svcResult = mysqli_query($conn, "SELECT * FROM customer_package_services WHERE customer_package_id='{$pkg['id']}'");
        $pkgServices = [];
        while($svc = mysqli_fetch_assoc($svcResult)){
            $pkgServices[] = $svc;
        }
        
        $pkgInclusiveTotal = 0;
        foreach($pkgServices as &$ps){
            $p = (float)($ps['price'] ?? 0);
            $g = (float)($ps['gst_percent'] ?? 0);
            $ps['gst_inclusive_total'] = round($p * (1 + $g / 100), 2);
            $pkgInclusiveTotal += $ps['gst_inclusive_total'];
        }
        unset($ps);
        $pkg['gst_inclusive_total'] = round($pkgInclusiveTotal, 2);
        $pkg['services'] = $pkgServices;
        $packages[] = $pkg;
    }
}
$cart['packages'] = $packages;

echo json_encode([
    "status" => true,
    "data" => $cart
]);

?>
