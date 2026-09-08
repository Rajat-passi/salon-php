<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT pc.*,
        (SELECT COUNT(*) FROM packages p WHERE p.category_id = pc.id) AS package_count
        FROM package_categories pc
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND pc.salon_id='$salonId'";
}

if(isset($_GET['status']) && $_GET['status'] !== ''){
    $statusVal = ($_GET['status'] === '1' || $_GET['status'] === 'active') ? '1' : '0';
    $sql .= " AND pc.status='$statusVal'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND pc.name LIKE '%$searchEsc%'";
}

$sql .= " ORDER BY pc.id DESC";

$result = mysqli_query($conn, $sql);

if(!$result){
    // If the packages table is not present, fall back to the category table
    // but KEEP the same salon, status, and search filters.
    $fallback = "SELECT * FROM package_categories WHERE 1=1";
    if($salonId !== null){
        $fallback .= " AND salon_id='" . (int)$salonId . "'";
    }

    if(isset($_GET['status']) && $_GET['status'] !== ''){
        $statusVal = ($_GET['status'] === '1' || $_GET['status'] === 'active') ? '1' : '0';
        $fallback .= " AND status='$statusVal'";
    }

    if(isset($_GET['search']) && $_GET['search'] !== ''){
        $searchEsc = invEscape($conn, $_GET['search']);
        $fallback .= " AND name LIKE '%$searchEsc%'";
    }

    $fallback .= " ORDER BY id DESC";
    $result = mysqli_query($conn, $fallback);
}

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    if(!isset($row['package_count'])){
        $row['package_count'] = 0;
    }
    $data[] = $row;
}

echo json_encode(["status" => true, "data" => $data]);

?>
