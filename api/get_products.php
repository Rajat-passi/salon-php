<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT p.*, b.brand_name AS brand_name, br.name AS branch_name, s.salon_name AS salon_name
        FROM products p
        LEFT JOIN product_brands b ON b.id = p.brand_id
        LEFT JOIN branches br ON br.id = p.branch_id
        LEFT JOIN salons s ON s.id = p.salon_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND p.salon_id='$salonId'";
}

if(!empty($_GET['status'])){
    $sql .= " AND p.status='1'";
}

if(!empty($_GET['retail'])){
    $sql .= " AND p.is_retail_product='1'";
}

if(!empty($_GET['brand_id'])){
    $brandIdEsc = invEscape($conn, $_GET['brand_id']);
    $sql .= " AND p.brand_id='$brandIdEsc'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND (p.name LIKE '%$searchEsc%' OR p.category LIKE '%$searchEsc%' OR p.sku LIKE '%$searchEsc%')";
}

$sql .= " ORDER BY p.name ASC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['status'] = (bool)$row['status'];
    $row['is_retail_product'] = (bool)$row['is_retail_product'];
    $row['is_service_consumable'] = (bool)$row['is_service_consumable'];
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>