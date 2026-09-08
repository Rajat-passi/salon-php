<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT p.*, v.name AS vendor_name, br.brand_name AS brand_name, b.name AS branch_name,
        GREATEST(p.low_stock_alert - p.current_stock, 0) AS required_quantity
        FROM products p
        LEFT JOIN vendors v ON v.id = p.vendor_id
        LEFT JOIN product_brands br ON br.id = p.brand_id
        LEFT JOIN branches b ON b.id = p.branch_id
        WHERE p.status='1' AND p.low_stock_alert > 0 AND p.current_stock <= p.low_stock_alert";

if($salonId !== null){
    $sql .= " AND p.salon_id='$salonId'";
}

$sql .= " ORDER BY (p.current_stock / GREATEST(p.low_stock_alert, 1)) ASC";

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
