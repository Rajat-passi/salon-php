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

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

// Self-heal the job-cart schema on shared hosting.
jcEnsureSchema($conn);

// Once a branch is locked into the session, it always wins over
// whatever the client sends (see api/select_branch.php). Falls back to
// the client-supplied value while no branch has been selected yet.
$tokenBranchId = invBranchId($decodedToken, $conn, $salonId, null);
$branchId = $tokenBranchId ?: (int)($data['branch_id'] ?? 0);
$customerName = invEscape($conn, $data['customer_name'] ?? '');
$phone = invEscape($conn, $data['phone'] ?? '');
$startTime = invEscape($conn, $data['start_time'] ?? '');
$staffId = !empty($data['staff_id']) ? (int)$data['staff_id'] : null;
$bookingNote = invEscape($conn, $data['booking_note'] ?? '');

// New row-based payload: [{service_id, staff_id, qty, gst_percent, package_id}, ...]
// Still accepts the old flat "service_ids" array for backward compatibility.
$serviceLines = [];
if(!empty($data['services']) && is_array($data['services'])){
    foreach($data['services'] as $line){
        $sid = (int)($line['service_id'] ?? 0);
        if($sid <= 0) continue;
        $serviceLines[] = [
            'service_id'   => $sid,
            'staff_id'     => !empty($line['staff_id']) ? (int)$line['staff_id'] : null,
            'qty'          => max(1, (int)($line['qty'] ?? 1)),
            'price'        => array_key_exists('price', $line) ? max(0, (float)$line['price']) : null,
            'gst_percent'  => array_key_exists('gst_percent', $line) ? max(0, (float)$line['gst_percent']) : null,
            'package_id'   => !empty($line['package_id']) ? (int)$line['package_id'] : null,
        ];
    }
} else {
    foreach(array_filter(array_map('intval', $data['service_ids'] ?? [])) as $sid){
        $serviceLines[] = ['service_id' => $sid, 'staff_id' => null, 'qty' => 1, 'gst_percent' => 0, 'package_id' => null];
    }
}

if(!$branchId){
    invResponse(400, ["status" => false, "message" => "Branch is required"]);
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
if($startTime === '' || !strtotime($startTime)){
    invResponse(400, ["status" => false, "message" => "A valid date and time is required"]);
}

// A job cart must contain at least one selected service/package service.
// Package selections are represented by their service rows in the payload.
// Reject empty carts before creating the customer/job-cart records.
if(count($serviceLines) === 0){
    invResponse(400, ["status" => false, "message" => "Please select at least one service or package before creating the job cart"]);
}

// Confirm the branch actually belongs to this salon
$branchCheck = mysqli_query($conn, "SELECT id FROM branches WHERE id='$branchId' AND salon_id='$salonId' LIMIT 1");
if(!$branchCheck || mysqli_num_rows($branchCheck) === 0){
    invResponse(400, ["status" => false, "message" => "Invalid branch"]);
}

if($staffId){
    $staffCheck = mysqli_query($conn, "SELECT id FROM staff WHERE id='$staffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
    if(!$staffCheck || mysqli_num_rows($staffCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid or unavailable staff"]);
    }
}

// Find an existing customer in this salon by phone, otherwise create one
$customerId = null;
$existing = mysqli_query($conn, "SELECT id FROM customers WHERE salon_id='$salonId' AND phone='$phone' LIMIT 1");
if($existing && mysqli_num_rows($existing) > 0){
    $row = mysqli_fetch_assoc($existing);
    $customerId = (int)$row['id'];
    mysqli_query($conn, "UPDATE customers SET name='$customerName' WHERE id='$customerId'");
} else {
    mysqli_query($conn, "INSERT INTO customers (salon_id, name, phone, status) VALUES ('$salonId', '$customerName', '$phone', 1)");
    $customerId = mysqli_insert_id($conn);
}

if(!$customerId){
    invResponse(500, ["status" => false, "message" => "Could not resolve customer"]);
}

// Resolve the customer's active membership at job-creation time. The membership
// is snapshotted onto the job cart so the final invoice can charge this exact
// prepaid membership balance. Membership is a payment source now, not a
// percentage discount, so no discount amount is calculated here.
membership_ensure_table($conn);
membership_ensure_customer_table($conn);
membership_ensure_wallet_transaction_table($conn);
$activeMembership = membership_get_active_customer($conn, $customerId, $salonId);
$membershipId = $activeMembership ? (int)$activeMembership['id'] : null;
$membershipDiscount = 0.0;
$createdBy = (int)($decodedToken['data']['user_id'] ?? 0);
$createdByValue = $createdBy ? "'$createdBy'" : "NULL";
$staffValue = $staffId ? "'$staffId'" : "NULL";

jcEnsureSchema($conn);
$membershipValue = $membershipId ? "'$membershipId'" : "NULL";
mysqli_query($conn, "
    INSERT INTO job_carts (salon_id, branch_id, customer_id, staff_id, job_cart_code, start_time, booking_note, status, created_by, membership_id, membership_discount_amount)
    VALUES ('$salonId', '$branchId', '$customerId', $staffValue, '', '$startTime', '$bookingNote', 'ACTIVE', $createdByValue, $membershipValue, '$membershipDiscount')
");

$jobCartId = mysqli_insert_id($conn);

if(!$jobCartId){
    invResponse(500, ["status" => false, "message" => "Could not create job cart"]);
}

$code = jcCode($jobCartId);
mysqli_query($conn, "UPDATE job_carts SET job_cart_code='$code' WHERE id='$jobCartId'");

foreach($serviceLines as $line){
    $serviceId = $line['service_id'];
    $serviceResult = mysqli_query($conn, "SELECT id, service_name, price, duration, gst_percent FROM services WHERE id='$serviceId' AND salon_id='$salonId' AND status='active' LIMIT 1");
    if(!$serviceResult || mysqli_num_rows($serviceResult) === 0) continue;
    $service = mysqli_fetch_assoc($serviceResult);
    $name = invEscape($conn, $service['service_name']);
    // Start with the current service values. For package rows, use the
    // customer-package snapshot as the default, but allow the Create Job page
    // to override Price and GST for THIS job. The edited values are stored on
    // job_cart_services and do not modify the customer's package definition.
    $price = (float)$service['price'];
    $gst = isset($service['gst_percent']) ? max(0, (float)$service['gst_percent']) : 0;
    if($line['package_id']){
        $packageIdForLookup = (int)$line['package_id'];
        $packageServiceResult = mysqli_query($conn, "SELECT price, gst_percent FROM customer_package_services WHERE customer_package_id='$packageIdForLookup' AND service_id='$serviceId' LIMIT 1");
        if($packageServiceResult && mysqli_num_rows($packageServiceResult) > 0){
            $packageService = mysqli_fetch_assoc($packageServiceResult);
            $packagePrice = (float)($packageService['price'] ?? 0);
            if($packagePrice > 0){
                $price = $packagePrice;
            }
            if(isset($packageService['gst_percent']) && $packageService['gst_percent'] !== null && $packageService['gst_percent'] !== ''){
                $gst = max(0, (float)$packageService['gst_percent']);
            }
        }

        // Price/GST supplied by Create Job take precedence for this job line.
        if($line['price'] !== null){
            $price = max(0, (float)$line['price']);
        }
        if($line['gst_percent'] !== null){
            $gst = max(0, (float)$line['gst_percent']);
        }
    } else {
        // Standalone service rows continue using the service master values.
        // Their existing Create Job behaviour is intentionally unchanged.
        if($line['gst_percent'] !== null){
            $gst = max(0, (float)$line['gst_percent']);
        }
    }
    $duration = invEscape($conn, $service['duration']);
    $qty = $line['qty'];
    $lineStaffId = $line['staff_id'];
    $lineCommissionPercent = 0.0;
    if($lineStaffId){
        $staffValidCheck = mysqli_query($conn, "SELECT id, commission_percent FROM staff WHERE id='$lineStaffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
        if(!$staffValidCheck || mysqli_num_rows($staffValidCheck) === 0){ $lineStaffId = null; }
        else { $staffRow = mysqli_fetch_assoc($staffValidCheck); $lineCommissionPercent = min(100,max(0,(float)($staffRow['commission_percent']??0))); }
    }
    $lineStaffValue = $lineStaffId ? "'$lineStaffId'" : "NULL";
    $packageId = $line['package_id'] ? "'{$line['package_id']}'" : "NULL";
    $inserted = false;
    if(jcEnsureSchema($conn)){
        $inserted = mysqli_query($conn, "
            INSERT INTO job_cart_services (job_cart_id, service_id, service_name, price, duration, qty, staff_id, gst_percent, commission_percent, package_id)
            VALUES ('$jobCartId', '$serviceId', '$name', '$price', '$duration', '$qty', $lineStaffValue, '$gst', '$lineCommissionPercent', $packageId)
        ");
    }

    if(!$inserted){
        // Legacy fallback: if ALTER TABLE is not permitted, store the GST-
        // inclusive amount directly in price. This guarantees package-only
        // carts still show the correct final amount on InfinityFree.
        $legacyPrice = $price * (1 + ($gst / 100));
        mysqli_query($conn, "
            INSERT INTO job_cart_services (job_cart_id, service_id, service_name, price, duration)
            VALUES ('$jobCartId', '$serviceId', '$name', '$legacyPrice', '$duration')
        ");
    }
}

jcRecalculate($conn, $jobCartId);

echo json_encode([
    "status" => true,
    "message" => "Job cart created",
    "data" => ["id" => $jobCartId, "job_cart_code" => $code]
]);

?>
