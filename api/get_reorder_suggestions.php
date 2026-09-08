<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT rs.*, p.name AS product_name, v.name AS vendor_name, b.name AS branch_name,
        pp.purchase_code AS converted_purchase_code
        FROM reorder_suggestions rs
        LEFT JOIN products p ON p.id = rs.product_id
        LEFT JOIN vendors v ON v.id = rs.vendor_id
        LEFT JOIN branches b ON b.id = rs.branch_id
        LEFT JOIN product_purchases pp ON pp.id = rs.converted_purchase_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND rs.salon_id='$salonId'";
}

if(!empty($_GET['status'])){
    $status = invEscape($conn, $_GET['status']);
    $sql .= " AND rs.status='$status'";
}

$sql .= " ORDER BY rs.created_at DESC, rs.id DESC";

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
