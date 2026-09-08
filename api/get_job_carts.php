<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("job_cart_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);

$sql = "SELECT jc.*, c.name AS customer_name, c.phone AS customer_phone,
        b.name AS branch_name, s.staff_name AS staff_name
        FROM job_carts jc
        LEFT JOIN customers c ON c.id = jc.customer_id
        LEFT JOIN branches b ON b.id = jc.branch_id
        LEFT JOIN staff s ON s.id = jc.staff_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND jc.salon_id='$salonId'";
}

if($branchId !== null){
    $sql .= " AND jc.branch_id='$branchId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND jc.status='$status'";
}

// Optional customer filter used by notification customer links.
// The authenticated salon/branch scope above still applies.
$customerId = (int)($_GET['customer_id'] ?? 0);
if($customerId > 0){
    $sql .= " AND jc.customer_id='$customerId'";
}

if(!empty($_GET['search'])){
    $search = invEscape($conn, $_GET['search']);
    $sql .= " AND (jc.job_cart_code LIKE '%$search%' OR c.name LIKE '%$search%' OR c.phone LIKE '%$search%')";
}

if(!empty($_GET['start_date'])){
    $startDate = invEscape($conn, $_GET['start_date']);
    $sql .= " AND DATE(jc.start_time) >= '$startDate'";
}

if(!empty($_GET['end_date'])){
    $endDate = invEscape($conn, $_GET['end_date']);
    $sql .= " AND DATE(jc.start_time) <= '$endDate'";
}

$sql .= " ORDER BY jc.created_at DESC, jc.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    // Rebuild the stored subtotal before returning the cart. This is important
    // for older package-only carts whose job_cart_services rows were saved
    // with price=0 while the real amounts live in customer_package_services.
    jcRecalculate($conn, (int)$row['id']);
    $row['subtotal'] = (float)$row['subtotal'];
    $fresh = mysqli_query($conn, "SELECT subtotal, total_duration_minutes FROM job_carts WHERE id='".(int)$row['id']."' LIMIT 1");
    if($fresh && mysqli_num_rows($fresh) > 0){
        $freshRow = mysqli_fetch_assoc($fresh);
        $row['subtotal'] = (float)$freshRow['subtotal'];
        $row['total_duration_minutes'] = (int)$freshRow['total_duration_minutes'];
    }
    $row['real_id'] = (int)$row['id'];
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>
