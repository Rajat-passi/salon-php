<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$customerName = invEscape($conn, $data['customer_name'] ?? '');
$phone = invEscape($conn, $data['phone'] ?? '');
$packageName = invEscape($conn, $data['package_name'] ?? '');
$serviceRows = is_array($data['services'] ?? null) ? $data['services'] : [];
$serviceIds = array_filter(array_map('intval', $data['service_ids'] ?? []));

// Create Job sends the exact rows currently visible in the cart so the
// package-service snapshot can preserve the GST % the user applied to each
// service. Keep service_ids as a backwards-compatible fallback.
if(count($serviceRows) > 0){
    $normalizedRows = [];
    foreach($serviceRows as $row){
        $sid = (int)($row['service_id'] ?? 0);
        if($sid <= 0) continue;
        $gst = (float)($row['gst_percent'] ?? 0);
        if(!is_finite($gst)) $gst = 0;
        $gst = max(0, min(100, $gst));
        $normalizedRows[] = [
            'service_id' => $sid,
            'gst_percent' => $gst
        ];
    }
    // A service should occur only once in a package snapshot.
    $deduped = [];
    foreach($normalizedRows as $row){
        $deduped[(string)$row['service_id']] = $row;
    }
    $normalizedRows = array_values($deduped);
    $serviceIds = array_map(function($row){ return (int)$row['service_id']; }, $normalizedRows);
} else {
    $normalizedRows = array_map(function($sid){
        return ['service_id' => (int)$sid, 'gst_percent' => null];
    }, $serviceIds);
}

if($customerName === ''){
    invResponse(400, ["status" => false, "message" => "Customer name is required"]);
}
if(!preg_match('/^[A-Za-z ]+$/', $customerName)){
    invResponse(400, ["status" => false, "message" => "Customer name must contain English letters only"]);
}
if($phone === ''){
    invResponse(400, ["status" => false, "message" => "Phone number is required"]);
}
if(!preg_match('/^[0-9]{10}$/', $phone)){
    invResponse(400, ["status" => false, "message" => "Phone number must be exactly 10 digits"]);
}
if($packageName === ''){
    invResponse(400, ["status" => false, "message" => "Package name is required"]);
}
if(count($serviceIds) === 0){
    invResponse(400, ["status" => false, "message" => "Select at least one service to save as a package"]);
}

// Find an existing customer in this salon by phone, otherwise create one
mysqli_begin_transaction($conn);

$customerId = null;
$existing = mysqli_query($conn, "SELECT id FROM customers WHERE salon_id='$salonId' AND phone='$phone' LIMIT 1");
if($existing && mysqli_num_rows($existing) > 0){
    $row = mysqli_fetch_assoc($existing);
    $customerId = (int)$row['id'];
    if(!mysqli_query($conn, "UPDATE customers SET name='$customerName' WHERE id='$customerId'")){
        mysqli_rollback($conn);
        invResponse(500, ["status" => false, "message" => "Could not update customer: " . mysqli_error($conn)]);
    }
} else {
    if(!mysqli_query($conn, "INSERT INTO customers (salon_id, name, phone, status) VALUES ('$salonId', '$customerName', '$phone', 1)")){
        mysqli_rollback($conn);
        invResponse(500, ["status" => false, "message" => "Could not create customer: " . mysqli_error($conn)]);
    }
    $customerId = mysqli_insert_id($conn);
}

if(!$customerId){
    invResponse(500, ["status" => false, "message" => "Could not resolve customer"]);
}

$services = [];
$total = 0;
foreach($normalizedRows as $requested){
    $serviceId = (int)$requested['service_id'];
    $serviceResult = mysqli_query($conn, "SELECT id, service_name, price, duration, gst_percent FROM services WHERE id='$serviceId' AND salon_id='$salonId' AND status='active' LIMIT 1");
    if(!$serviceResult || mysqli_num_rows($serviceResult) === 0) continue;
    $service = mysqli_fetch_assoc($serviceResult);

    // If Create Job supplied a GST value, preserve that exact value in the
    // customer_package_services snapshot. Otherwise use the service master.
    $masterGst = max(0, min(100, (float)($service['gst_percent'] ?? 0)));
    $snapshotGst = $requested['gst_percent'] === null ? $masterGst : max(0, min(100, (float)$requested['gst_percent']));
    $service['gst_percent'] = $snapshotGst;

    $services[] = $service;
    $total += (float)$service['price'];
}

if(count($services) === 0){
    invResponse(400, ["status" => false, "message" => "None of the selected services are available"]);
}

$createdBy = (int)($decodedToken['data']['user_id'] ?? 0);
$createdByValue = $createdBy ? "'$createdBy'" : "NULL";
$nameValue = $packageName !== '' ? "'$packageName'" : "NULL";

if(!mysqli_query($conn, "
    INSERT INTO customer_packages (salon_id, customer_id, package_code, package_name, total_price, status, created_by)
    VALUES ('$salonId', '$customerId', '', $nameValue, '$total', 'ACTIVE', $createdByValue)
")){
    $dbError = mysqli_error($conn);
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Could not create package: " . $dbError]);
}

$packageId = mysqli_insert_id($conn);
if(!$packageId){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Could not create package"]);
}

$code = "PKG-" . str_pad($packageId, 5, "0", STR_PAD_LEFT);
if(!mysqli_query($conn, "UPDATE customer_packages SET package_code='$code' WHERE id='$packageId'")){
    $dbError = mysqli_error($conn);
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Could not finalize package: " . $dbError]);
}

foreach($services as $service){
    $name = invEscape($conn, $service['service_name']);
    $price = (float)$service['price'];
    $duration = invEscape($conn, $service['duration']);
    $gstPercent = max(0, min(100, (float)($service['gst_percent'] ?? 0)));
    $insertSql = "
        INSERT INTO customer_package_services (customer_package_id, service_id, service_name, price, duration, gst_percent)
        VALUES ('$packageId', '{$service['id']}', '$name', '$price', '$duration', '$gstPercent')
    ";
    if(!mysqli_query($conn, $insertSql)){
        $dbError = mysqli_error($conn);
        mysqli_rollback($conn);
        invResponse(500, ["status" => false, "message" => "Could not save package service (service ID {$service['id']}): " . $dbError]);
    }
}

mysqli_commit($conn);

echo json_encode([
    "status" => true,
    "message" => "Saved as package " . $code,
    "data" => ["id" => $packageId, "package_code" => $code]
]);

?>
