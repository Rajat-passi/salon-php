<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$role = $decodedToken['data']['role'] ?? '';
// Super Admin has two intentional modes: global (View All) and branch-scoped
// (a branch card). The verified JWT decides which mode is active.
$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);
$userId = (int)($decodedToken['data']['user_id'] ?? 0);

function dashboardHasColumn($conn, $table, $column){
    static $cache = [];
    $key = $table . '.' . $column;
    if(array_key_exists($key, $cache)) return $cache[$key];
    $table = preg_replace('/[^A-Za-z0-9_]/', '', $table);
    $column = preg_replace('/[^A-Za-z0-9_]/', '', $column);
    $result = mysqli_query($conn, "SHOW COLUMNS FROM `$table` LIKE '$column'");
    return $cache[$key] = ($result && mysqli_num_rows($result) > 0);
}

function invCount($conn, $table, $salonId, $branchId = null, $extraWhere = ''){
    $sql = "SELECT COUNT(*) AS c FROM `$table` WHERE 1=1";
    if($salonId !== null){
        $sql .= " AND salon_id='" . (int)$salonId . "'";
    }
    if($branchId !== null && dashboardHasColumn($conn, $table, 'branch_id')){
        $sql .= " AND branch_id='" . (int)$branchId . "'";
    }
    if($extraWhere !== ''){
        $sql .= " AND $extraWhere";
    }
    $result = mysqli_query($conn, $sql);
    if(!$result) return 0;
    $row = mysqli_fetch_assoc($result);
    return (int)($row['c'] ?? 0);
}

$totalSalons = 0;
if($role === 'super_admin' && $branchId === null){
    $salonResult = mysqli_query($conn, "SELECT COUNT(*) AS c FROM salons");
    $totalSalons = $salonResult ? (int)(mysqli_fetch_assoc($salonResult)['c'] ?? 0) : 0;
}

$branches = invCount($conn, "branches", $salonId, $branchId);
$staff = invCount($conn, "staff", $salonId, $branchId);
$customers = invCount($conn, "customers", $salonId, $branchId);
$services = invCount($conn, "services", $salonId, $branchId);
$appointments = invCount($conn, "appointments", $salonId, $branchId);
$invoices = invCount($conn, "invoices", $salonId, $branchId);
$payments = invCount($conn, "payments", $salonId, $branchId);

if(in_array($role, ["super_admin", "admin"], true)){
    $supportTickets = invCount($conn, "support_tickets", $salonId, $branchId);
}else{
    $supportTickets = invCount($conn, "support_tickets", $salonId, $branchId, "raised_by_user_id='$userId'");
}

$todaySql = "SELECT COUNT(*) AS c FROM appointments WHERE DATE(start_time)=CURDATE() AND status NOT IN ('CANCELLED')";
if($salonId !== null){
    $todaySql .= " AND salon_id='$salonId'";
}
if($branchId !== null && dashboardHasColumn($conn, 'appointments', 'branch_id')){
    $todaySql .= " AND branch_id='" . (int)$branchId . "'";
}
$todayResult = mysqli_query($conn, $todaySql);
$todayBookings = $todayResult ? (int)(mysqli_fetch_assoc($todayResult)['c'] ?? 0) : 0;

$receivedSql = "SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE 1=1";
if($salonId !== null){
    $receivedSql .= " AND salon_id='$salonId'";
}
if($branchId !== null && dashboardHasColumn($conn, 'payments', 'branch_id')){
    $receivedSql .= " AND branch_id='" . (int)$branchId . "'";
}
$receivedResult = mysqli_query($conn, $receivedSql);
$totalReceived = $receivedResult ? (float)(mysqli_fetch_assoc($receivedResult)['total'] ?? 0) : 0;

$balanceSql = "SELECT COALESCE(SUM(balance_amount),0) AS total FROM invoices WHERE payment_status != 'CANCELLED'";
if($salonId !== null){
    $balanceSql .= " AND salon_id='$salonId'";
}
if($branchId !== null && dashboardHasColumn($conn, 'invoices', 'branch_id')){
    $balanceSql .= " AND branch_id='" . (int)$branchId . "'";
}
$balanceResult = mysqli_query($conn, $balanceSql);
$invoiceBalance = $balanceResult ? (float)(mysqli_fetch_assoc($balanceResult)['total'] ?? 0) : 0;

// Upcoming appointments (today onward, not cancelled/no-show)
$upcomingSql = "SELECT a.*, c.name AS customer_name, s.staff_name AS staff_name
                FROM appointments a
                LEFT JOIN customers c ON c.id = a.customer_id
                LEFT JOIN staff s ON s.id = a.staff_id
                WHERE a.start_time >= NOW() AND a.status NOT IN ('CANCELLED', 'NO_SHOW')";
if($salonId !== null){
    $upcomingSql .= " AND a.salon_id='$salonId'";
}
if($branchId !== null && dashboardHasColumn($conn, 'appointments', 'branch_id')){
    $upcomingSql .= " AND a.branch_id='" . (int)$branchId . "'";
}
$upcomingSql .= " ORDER BY a.start_time ASC LIMIT 6";
$upcomingResult = mysqli_query($conn, $upcomingSql);
$upcoming = [];
if($upcomingResult){
    while($row = mysqli_fetch_assoc($upcomingResult)){
        $upcoming[] = $row;
    }
}

echo json_encode([
    "status" => true,
    "data" => [
        "total_salons" => $totalSalons,
        "branches" => $branches,
        "staff" => $staff,
        "customers" => $customers,
        "services" => $services,
        "appointments" => $appointments,
        "invoices" => $invoices,
        "payments" => $payments,
        "support_tickets" => $supportTickets,
        "today_bookings" => $todayBookings,
        "total_received" => $totalReceived,
        "invoice_balance" => $invoiceBalance,
        "upcoming_appointments" => $upcoming
    ]
]);

?>
