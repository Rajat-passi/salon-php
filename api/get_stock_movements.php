<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT sm.*, p.name AS product_name
        FROM stock_movements sm
        LEFT JOIN products p ON p.id = sm.product_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND sm.salon_id='$salonId'";
}

if(!empty($_GET['product_id'])){
    $productId = intval($_GET['product_id']);
    $sql .= " AND sm.product_id='$productId'";
}

if(!empty($_GET['type'])){
    $type = invEscape($conn, $_GET['type']);
    $sql .= " AND sm.type='$type'";
}

if(!empty($_GET['from'])){
    $from = invEscape($conn, $_GET['from']);
    $sql .= " AND sm.created_at >= '$from 00:00:00'";
}

if(!empty($_GET['to'])){
    $to = invEscape($conn, $_GET['to']);
    $sql .= " AND sm.created_at <= '$to 23:59:59'";
}

$sql .= " ORDER BY sm.created_at DESC, sm.id DESC";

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
