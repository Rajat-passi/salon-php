<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("appointment_helpers.php");
apptEnsureServicesTable($conn);

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);

$sql = "SELECT a.*, c.name AS customer_name, c.phone AS customer_phone,
        b.name AS branch_name, s.staff_name AS staff_name, s.role AS staff_role,
        u.username AS created_by_name
        FROM appointments a
        LEFT JOIN customers c ON c.id = a.customer_id
        LEFT JOIN branches b ON b.id = a.branch_id
        LEFT JOIN staff s ON s.id = a.staff_id
        LEFT JOIN users u ON u.id = a.created_by
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND a.salon_id='$salonId'";
}

if($branchId !== null){
    $sql .= " AND a.branch_id='$branchId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND a.status='$status'";
}

if(!empty($_GET['staff_id'])){
    $staffId = intval($_GET['staff_id']);
    $sql .= " AND a.staff_id='$staffId'";
}

if(!empty($_GET['date'])){
    $date = invEscape($conn, $_GET['date']);
    $sql .= " AND DATE(a.start_time) = '$date'";
}

if(!empty($_GET['start_date'])){
    $startDate = invEscape($conn, $_GET['start_date']);
    $sql .= " AND DATE(a.start_time) >= '$startDate'";
}

if(!empty($_GET['end_date'])){
    $endDate = invEscape($conn, $_GET['end_date']);
    $sql .= " AND DATE(a.start_time) <= '$endDate'";
}

$sql .= " ORDER BY a.start_time ASC";

$result = mysqli_query($conn, $sql);
if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['services'] = [];
    $svcResult = mysqli_query($conn, "SELECT aps.*, st.staff_name AS staff_name FROM appointment_services aps LEFT JOIN staff st ON st.id=aps.staff_id WHERE aps.appointment_id='".(int)$row['id']."' ORDER BY aps.id ASC");
    $base = 0; $gst = 0; $duration = 0;
    if($svcResult){
        while($svc = mysqli_fetch_assoc($svcResult)){
            $svc['id'] = (int)$svc['id'];
            $svc['service_id'] = (int)$svc['service_id'];
            $svc['price'] = (float)$svc['price'];
            $svc['duration_minutes'] = (int)$svc['duration_minutes'];
            $svc['gst_percent'] = (float)$svc['gst_percent'];
            $svc['line_total'] = (float)$svc['line_total'];
            $svc['staff_id'] = $svc['staff_id'] !== null ? (int)$svc['staff_id'] : null;
            $row['services'][] = $svc;
            $base += $svc['price'];
            $gst += $svc['price'] * $svc['gst_percent'] / 100;
            $duration += $svc['duration_minutes'];
        }
    }
    if(count($row['services']) > 0){
        $row['service_count'] = count($row['services']);
        $row['subtotal_amount'] = round($base, 2);
        $row['gst_amount'] = round($gst, 2);
        $row['estimated_amount'] = round($base + $gst, 2);
        $row['duration_minutes'] = $duration;
        $row['service_name'] = $row['services'][0]['service_name'];
    } else {
        $row['service_count'] = 0;
        $row['subtotal_amount'] = (float)$row['estimated_amount'];
        $row['gst_amount'] = 0;
    }
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
