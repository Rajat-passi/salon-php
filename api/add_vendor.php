<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();

if(empty($data['name'])){
    invResponse(400, ["status" => false, "message" => "Vendor name is required"]);
}

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$name = invEscape($conn, $data['name']);
$contactPerson = invEscape($conn, $data['contact_person'] ?? '');
$email = invEscape($conn, $data['email'] ?? '');
$phone = invEscape($conn, $data['phone'] ?? '');
$address = invEscape($conn, $data['address'] ?? '');
$gst = invEscape($conn, $data['gst'] ?? '');
$paymentTerms = invEscape($conn, $data['payment_terms'] ?? '');

$check = mysqli_query($conn, "SELECT id FROM vendors WHERE salon_id='$salonId' AND LOWER(name)=LOWER('$name') LIMIT 1");

if($check && mysqli_num_rows($check) > 0){
    invResponse(409, ["status" => false, "message" => "Vendor with this name already exists"]);
}

$sql = "INSERT INTO vendors
(salon_id, name, contact_person, email, phone, address, gst, payment_terms, status)
VALUES
('$salonId', '$name', " .
    ($contactPerson !== '' ? "'$contactPerson'" : "NULL") . ", " .
    ($email !== '' ? "'$email'" : "NULL") . ", " .
    ($phone !== '' ? "'$phone'" : "NULL") . ", " .
    ($address !== '' ? "'$address'" : "NULL") . ", " .
    ($gst !== '' ? "'$gst'" : "NULL") . ", " .
    ($paymentTerms !== '' ? "'$paymentTerms'" : "NULL") . ", 1)";

if(mysqli_query($conn, $sql)){
    $id = mysqli_insert_id($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Vendor added successfully",
        "real_id" => $id,
        "id" => $id,
        "name" => $data['name']
    ]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
