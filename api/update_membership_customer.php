<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin","admin","user","staff"]);

$data = invReadJson();
$customerId = (int)($data['customer_id'] ?? $data['id'] ?? 0);
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

if($customerId <= 0){
    invResponse(400, ["status"=>false,"message"=>"A valid customer ID is required"]);
}

invValidateCustomerFields($data['name'] ?? '', $data['phone'] ?? '', $data['email'] ?? '');

$name = invEscape($conn, trim($data['name']));
$phone = invEscape($conn, trim($data['phone']));
$email = invEscape($conn, trim($data['email'] ?? ''));

$check = mysqli_query($conn, "SELECT id FROM customers WHERE id='".$customerId."' AND salon_id='".(int)$salonId."' LIMIT 1");
if(!$check || mysqli_num_rows($check) === 0){
    invResponse(404, ["status"=>false,"message"=>"Customer not found"]);
}

// Do not silently move the customer to another salon/branch from this popup.
$sql = "UPDATE customers SET
            name='".$name."',
            phone='".$phone."',
            email=".($email !== '' ? "'".$email."'" : "NULL")."
        WHERE id='".$customerId."' AND salon_id='".(int)$salonId."'";

if(!mysqli_query($conn, $sql)){
    invResponse(500, ["status"=>false,"message"=>mysqli_error($conn)]);
}

invResponse(200, ["status"=>true,"message"=>"Customer details updated successfully"]);
?>
