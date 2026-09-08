<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

if($salonId !== null){
    invSyncStockAlerts($conn, $salonId);
}

$sql = "SELECT sa.*, p.name AS product_name, b.name AS branch_name
        FROM stock_alerts sa
        LEFT JOIN products p ON p.id = sa.product_id
        LEFT JOIN branches b ON b.id = sa.branch_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND sa.salon_id='$salonId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND sa.status='$status'";
}

$sql .= " ORDER BY sa.created_at DESC, sa.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>