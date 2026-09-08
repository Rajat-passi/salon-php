<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("appointment_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);
apptEnsureColumns($conn);
apptEnsureServicesTable($conn);

$tokenBranchId = invBranchId($decodedToken, $conn, $salonId, null);
$branchId = $tokenBranchId ?: (int)($data['branch_id'] ?? 0);
if(!$branchId){
    $fallback = mysqli_query($conn, "SELECT id FROM branches WHERE salon_id='$salonId' AND status='active' ORDER BY id ASC LIMIT 1");
    if($fallback && ($r = mysqli_fetch_assoc($fallback))) $branchId = (int)$r['id'];
}
if(!$branchId) invResponse(400, ["status" => false, "message" => "At least one active branch is required"]);

$branchCheck = mysqli_query($conn, "SELECT id FROM branches WHERE id='$branchId' AND salon_id='$salonId' LIMIT 1");
if(!$branchCheck || mysqli_num_rows($branchCheck) === 0) invResponse(400, ["status" => false, "message" => "Invalid branch"]);

$startTime = invEscape($conn, $data['start_time'] ?? '');
if($startTime === '' || !strtotime($startTime)) invResponse(400, ["status" => false, "message" => "A valid date and time is required"]);

$allowedStatuses = ["SCHEDULED", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED", "NO_SHOW"];
$status = strtoupper(trim($data['status'] ?? 'SCHEDULED'));
if(!in_array($status, $allowedStatuses, true)) $status = 'SCHEDULED';

// Customer: prefer an explicitly selected existing customer. Otherwise retain
// the original name+phone create/find behaviour for compatibility.
$customerId = !empty($data['customer_id']) ? (int)$data['customer_id'] : 0;
$customerName = trim((string)($data['customer_name'] ?? ''));
$phone = preg_replace('/\D+/', '', (string)($data['phone'] ?? ''));

if($customerId){
    $cr = mysqli_query($conn, "SELECT id, name, phone FROM customers WHERE id='$customerId' AND salon_id='$salonId' LIMIT 1");
    if(!$cr || mysqli_num_rows($cr) === 0) invResponse(400, ["status" => false, "message" => "Invalid customer"]);
    $customer = mysqli_fetch_assoc($cr);
    $customerName = $customer['name'];
    $phone = $customer['phone'];
} else {
    if($phone && !preg_match('/^[0-9]{10}$/', $phone)) invResponse(400, ["status" => false, "message" => "Phone number must be exactly 10 digits"]);
    if(!$phone && !$customerName) invResponse(400, ["status" => false, "message" => "Select a customer"]);
    $customerNameEsc = invEscape($conn, $customerName ?: 'Walk-in');
    $phoneEsc = invEscape($conn, $phone);
    if($phone){
        $existing = mysqli_query($conn, "SELECT id FROM customers WHERE salon_id='$salonId' AND phone='$phoneEsc' LIMIT 1");
        if($existing && mysqli_num_rows($existing) > 0){
            $row = mysqli_fetch_assoc($existing); $customerId = (int)$row['id'];
            mysqli_query($conn, "UPDATE customers SET name='$customerNameEsc' WHERE id='$customerId'");
        }
    }
    if(!$customerId){
        mysqli_query($conn, "INSERT INTO customers (salon_id, name, phone, status) VALUES ('$salonId', '$customerNameEsc', '$phoneEsc', 1)");
        $customerId = mysqli_insert_id($conn);
    }
}
if(!$customerId) invResponse(500, ["status" => false, "message" => "Could not resolve customer"]);

$rawServices = $data['services'] ?? [];
// Backward compatibility with the old single-service payload.
if(!is_array($rawServices) || count($rawServices) === 0){
    $sid = !empty($data['service_id']) ? (int)$data['service_id'] : 0;
    if($sid) $rawServices = [["service_id" => $sid, "staff_id" => $data['staff_id'] ?? null]];
}
if(!is_array($rawServices) || count($rawServices) === 0) invResponse(400, ["status" => false, "message" => "Add at least one service"]);

$services = [];
$totalBase = 0; $totalGst = 0; $totalDuration = 0;
$primaryStaffId = null;

foreach($rawServices as $line){
    $serviceId = (int)($line['service_id'] ?? 0);
    if(!$serviceId) continue;
    $sr = mysqli_query($conn, "SELECT id, service_name, price, duration, gst_percent FROM services WHERE id='$serviceId' AND salon_id='$salonId' AND status='active' LIMIT 1");
    if(!$sr || mysqli_num_rows($sr) === 0) invResponse(400, ["status" => false, "message" => "Invalid service selected"]);
    $svc = mysqli_fetch_assoc($sr);

    $staffId = !empty($line['staff_id']) ? (int)$line['staff_id'] : null;
    if($staffId){
        $st = mysqli_query($conn, "SELECT id FROM staff WHERE id='$staffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
        if(!$st || mysqli_num_rows($st) === 0) invResponse(400, ["status" => false, "message" => "Invalid or unavailable staff"]);
        if($primaryStaffId === null) $primaryStaffId = $staffId;
    }

    $price = (float)$svc['price'];
    $duration = (int)$svc['duration'] ?: 30;
    $gst = max(0, min(100, (float)($svc['gst_percent'] ?? 0)));
    $gstAmount = $price * $gst / 100;
    $lineTotal = $price + $gstAmount;
    $services[] = compact('serviceId','staffId','price','duration','gst','lineTotal') + ['serviceName' => $svc['service_name']];
    $totalBase += $price; $totalGst += $gstAmount; $totalDuration += $duration;
}
if(!$services) invResponse(400, ["status" => false, "message" => "Add at least one valid service"]);

$endTime = date('Y-m-d H:i:s', strtotime($startTime) + ($totalDuration * 60));
foreach($services as $line){
    if($line['staffId'] && apptHasConflict($conn, $line['staffId'], $startTime, $endTime)){
        invResponse(409, ["status" => false, "message" => "This staff member already has an appointment that overlaps this time slot"]);
    }
}

$createdBy = (int)($decodedToken['data']['user_id'] ?? 0);
$createdByValue = $createdBy ? "'$createdBy'" : "NULL";
$staffValue = $primaryStaffId ? "'$primaryStaffId'" : "NULL";
$first = $services[0];
$serviceName = invEscape($conn, $first['serviceName']);
$bookingNote = invEscape($conn, $data['booking_note'] ?? '');
$internalNote = invEscape($conn, $data['internal_note'] ?? '');
$estimated = $totalBase + $totalGst;

mysqli_begin_transaction($conn);
try {
    $sql = "INSERT INTO appointments
        (salon_id, branch_id, customer_id, staff_id, service_id, service_name, appointment_code, start_time, end_time, duration_minutes, estimated_amount, status, booking_note, internal_note, created_by)
        VALUES ('$salonId', '$branchId', '$customerId', $staffValue, '{$first['serviceId']}', '$serviceName', '', '$startTime', '$endTime', '$totalDuration', '$estimated', '$status', '$bookingNote', '$internalNote', $createdByValue)";
    if(!mysqli_query($conn, $sql)) throw new Exception(mysqli_error($conn));
    $appointmentId = mysqli_insert_id($conn);
    if(!$appointmentId) throw new Exception('Could not create appointment');
    $code = apptCode($appointmentId);
    if(!mysqli_query($conn, "UPDATE appointments SET appointment_code='$code' WHERE id='$appointmentId'")) throw new Exception(mysqli_error($conn));

    foreach($services as $line){
        $name = invEscape($conn, $line['serviceName']);
        $staffSql = $line['staffId'] ? "'{$line['staffId']}'" : "NULL";
        $price = number_format($line['price'], 2, '.', '');
        $gst = number_format($line['gst'], 2, '.', '');
        $lineTotal = number_format($line['lineTotal'], 2, '.', '');
        $sql = "INSERT INTO appointment_services (appointment_id, service_id, service_name, staff_id, price, duration_minutes, gst_percent, line_total)
                VALUES ('$appointmentId', '{$line['serviceId']}', '$name', $staffSql, '$price', '{$line['duration']}', '$gst', '$lineTotal')";
        if(!mysqli_query($conn, $sql)) throw new Exception(mysqli_error($conn));
    }
    mysqli_commit($conn);
    echo json_encode(["status" => true, "message" => "Appointment booked", "data" => ["id" => $appointmentId, "appointment_code" => $code]]);
} catch(Exception $e){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => $e->getMessage()]);
}
?>
