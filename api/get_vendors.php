<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT v.*,
        (SELECT COUNT(*) FROM products p WHERE p.vendor_id = v.id) AS products_count,
        (SELECT COUNT(*) FROM product_purchases pp WHERE pp.vendor_id = v.id) AS purchases_count,
        (SELECT COUNT(*) FROM vendor_payments vp WHERE vp.vendor_id = v.id) AS payments_count
        FROM vendors v
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND v.salon_id='$salonId'";
}

if(isset($_GET['status']) && $_GET['status'] !== ''){
    $statusVal = ($_GET['status'] === '1' || $_GET['status'] === 'active') ? '1' : '0';
    $sql .= " AND v.status='$statusVal'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND (v.name LIKE '%$searchEsc%' OR v.contact_person LIKE '%$searchEsc%' OR v.phone LIKE '%$searchEsc%')";
}

$sql .= " ORDER BY v.name ASC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['status'] = (bool)$row['status'];
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>