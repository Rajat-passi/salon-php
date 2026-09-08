<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = invReadJson();

invValidateCustomerFields($data['name'] ?? '', $data['phone'] ?? '', $data['email'] ?? '');

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$name = invEscape($conn, $data['name']);
$phone = invEscape($conn, $data['phone'] ?? '');
$email = invEscape($conn, $data['email'] ?? '');
$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;

$sql = "INSERT INTO customers (salon_id, name, phone, email, branch_id, status)
        VALUES ('$salonId', '$name', " . ($phone !== '' ? "'$phone'" : "NULL") . ", " . ($email !== '' ? "'$email'" : "NULL") . ", " . ($branchId ? "'$branchId'" : "NULL") . ", 1)";

if(mysqli_query($conn, $sql)){
    $id = mysqli_insert_id($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Customer added successfully",
        "real_id" => $id,
        "id" => $id,
        "name" => $data['name']
    ]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
