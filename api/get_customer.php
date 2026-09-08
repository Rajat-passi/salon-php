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
$id = (int)($_GET['id'] ?? 0);

if($id <= 0){
    invResponse(400, ["status" => false, "message" => "A valid customer ID is required"]);
}

$sql = "SELECT c.*, br.name AS branch_name
        FROM customers c
        LEFT JOIN branches br ON br.id = c.branch_id
        WHERE c.id='$id'";

if($salonId !== null){
    $sql .= " AND c.salon_id='$salonId'";
}

$result = mysqli_query($conn, $sql);

if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Customer not found"]);
}

$row = mysqli_fetch_assoc($result);
membership_ensure_table($conn);
membership_ensure_customer_table($conn);
$row['real_id'] = (int)$row['id'];
$row['customer_code'] = "CUS-" . str_pad($row['real_id'], 4, "0", STR_PAD_LEFT);
$row['status'] = (bool)$row['status'];
$row['membership'] = membership_get_active_customer($conn, (int)$row['id'], (int)$salonId);

echo json_encode(["status" => true, "data" => $row]);

?>
