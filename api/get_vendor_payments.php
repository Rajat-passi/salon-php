<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT vp.*, v.name AS vendor_name, pp.purchase_code, b.name AS branch_name
        FROM vendor_payments vp
        LEFT JOIN vendors v ON v.id = vp.vendor_id
        LEFT JOIN product_purchases pp ON pp.id = vp.purchase_id
        LEFT JOIN branches b ON b.id = vp.branch_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND vp.salon_id='$salonId'";
}

if(!empty($_GET['vendor_id'])){
    $vendorId = intval($_GET['vendor_id']);
    $sql .= " AND vp.vendor_id='$vendorId'";
}

if(!empty($_GET['purchase_id'])){
    $purchaseId = intval($_GET['purchase_id']);
    $sql .= " AND vp.purchase_id='$purchaseId'";
}

if(!empty($_GET['method'])){
    $methodEsc = invEscape($conn, $_GET['method']);
    $sql .= " AND vp.payment_method='$methodEsc'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND pp.purchase_code LIKE '%$searchEsc%'";
}

$sql .= " ORDER BY vp.payment_date DESC, vp.id DESC";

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