<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT pp.*,
        (SELECT COUNT(*) FROM product_purchase_items ppi WHERE ppi.purchase_id = pp.id) AS items_count
        FROM product_purchases pp
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND pp.salon_id='$salonId'";
}

$role = $decodedToken['data']['role'] ?? '';
$tokenBranchId = intval($decodedToken['data']['branch_id'] ?? 0);

if($role === "user" && $tokenBranchId > 0){
    $sql .= " AND pp.branch_id='$tokenBranchId'";
}

if(!empty($_GET['vendor_id'])){
    $vendorId = intval($_GET['vendor_id']);
    $sql .= " AND pp.vendor_id='$vendorId'";
}

$sql .= " ORDER BY pp.purchase_date DESC, pp.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['items'] = array_fill(0, (int)$row['items_count'], true); // length used by UI for "Items" column count
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>
