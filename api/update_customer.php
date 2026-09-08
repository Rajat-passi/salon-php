<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = invReadJson();
$id = invRequestId($data);
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

invValidateCustomerFields($data['name'] ?? '', $data['phone'] ?? '', $data['email'] ?? '');

$name = invEscape($conn, $data['name']);
$phone = invEscape($conn, $data['phone'] ?? '');
$email = invEscape($conn, $data['email'] ?? '');
$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;

$check = mysqli_query($conn, "SELECT id FROM customers WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status" => false, "message" => "Customer not found"]);
}

$sql = "UPDATE customers SET
    name='$name',
    phone=" . ($phone !== '' ? "'$phone'" : "NULL") . ",
    email=" . ($email !== '' ? "'$email'" : "NULL") . ",
    branch_id=" . ($branchId ? "'$branchId'" : "NULL") . "
    WHERE id='$id' AND salon_id='$salonId'";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

invResponse(200, ["status" => true, "message" => "Customer updated"]);

?>
