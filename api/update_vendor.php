<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();
$id = invRequestId($data);

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$existing = mysqli_query($conn, "SELECT * FROM vendors WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Vendor not found"]);
}
$vendor = mysqli_fetch_assoc($existing);

$name = isset($data['name']) ? invEscape($conn, $data['name']) : $vendor['name'];
$contactPerson = array_key_exists('contact_person', $data) ? ($data['contact_person'] !== null ? invEscape($conn, $data['contact_person']) : null) : $vendor['contact_person'];
$email = array_key_exists('email', $data) ? ($data['email'] !== null ? invEscape($conn, $data['email']) : null) : $vendor['email'];
$phone = array_key_exists('phone', $data) ? ($data['phone'] !== null ? invEscape($conn, $data['phone']) : null) : $vendor['phone'];
$address = array_key_exists('address', $data) ? ($data['address'] !== null ? invEscape($conn, $data['address']) : null) : $vendor['address'];
$gst = array_key_exists('gst', $data) ? ($data['gst'] !== null ? invEscape($conn, $data['gst']) : null) : $vendor['gst'];
$paymentTerms = array_key_exists('payment_terms', $data) ? ($data['payment_terms'] !== null ? invEscape($conn, $data['payment_terms']) : null) : $vendor['payment_terms'];
$status = array_key_exists('status', $data) ? (intval($data['status']) ? 1 : 0) : intval($vendor['status']);

if($name === ''){
    invResponse(400, ["status" => false, "message" => "Vendor name is required"]);
}

$check = mysqli_query($conn, "SELECT id FROM vendors WHERE salon_id='$salonId' AND LOWER(name)=LOWER('$name') AND id!='$id' LIMIT 1");
if($check && mysqli_num_rows($check) > 0){
    invResponse(409, ["status" => false, "message" => "Vendor with this name already exists"]);
}

$sql = "UPDATE vendors SET
    name='$name',
    contact_person=" . ($contactPerson !== null ? "'$contactPerson'" : "NULL") . ",
    email=" . ($email !== null ? "'$email'" : "NULL") . ",
    phone=" . ($phone !== null ? "'$phone'" : "NULL") . ",
    address=" . ($address !== null ? "'$address'" : "NULL") . ",
    gst=" . ($gst !== null ? "'$gst'" : "NULL") . ",
    payment_terms=" . ($paymentTerms !== null ? "'$paymentTerms'" : "NULL") . ",
    status='$status'
WHERE id='$id' AND salon_id='$salonId'";

if(mysqli_query($conn, $sql)){
    invResponse(200, ["status" => true, "message" => "Vendor updated successfully"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
