<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$sql = "SELECT c.*, br.name AS branch_name, s.salon_name AS salon_name
        FROM customers c
        LEFT JOIN branches br ON br.id = c.branch_id
        LEFT JOIN salons s ON s.id = c.salon_id
        WHERE 1=1";

if($salonId !== null){
    $sql .= " AND c.salon_id='$salonId'";
}

if(isset($_GET['status']) && $_GET['status'] !== ''){
    $statusVal = ($_GET['status'] === '1' || $_GET['status'] === 'active') ? '1' : '0';
    $sql .= " AND c.status='$statusVal'";
}

if(isset($_GET['search']) && $_GET['search'] !== ''){
    $searchEsc = invEscape($conn, $_GET['search']);
    $sql .= " AND (c.name LIKE '%$searchEsc%' OR c.phone LIKE '%$searchEsc%')";
}

$sql .= " ORDER BY c.name ASC";

$result = mysqli_query($conn, $sql);

if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
membership_ensure_table($conn);
membership_ensure_customer_table($conn);

while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    $row['customer_code'] = "CUS-" . str_pad($row['real_id'], 4, "0", STR_PAD_LEFT);
    $row['status'] = (bool)$row['status'];
    $row['membership'] = membership_get_active_customer($conn, (int)$row['id'], (int)($row['salon_id'] ?? 0));
    $data[] = $row;
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>
