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

$existing = mysqli_query($conn, "SELECT id FROM vendors WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Vendor not found"]);
}

$counts = mysqli_fetch_assoc(mysqli_query(
    $conn,
    "SELECT
        (SELECT COUNT(*) FROM products p WHERE p.vendor_id = '$id') AS products_count,
        (SELECT COUNT(*) FROM product_purchases pp WHERE pp.vendor_id = '$id') AS purchases_count,
        (SELECT COUNT(*) FROM vendor_payments vp WHERE vp.vendor_id = '$id') AS payments_count"
));

$total = (int)$counts['products_count'] + (int)$counts['purchases_count'] + (int)$counts['payments_count'];

if($total > 0){
    invResponse(409, [
        "status" => false,
        "message" => "Cannot delete a vendor with related inventory or payments"
    ]);
}

if(mysqli_query($conn, "DELETE FROM vendors WHERE id='$id' AND salon_id='$salonId'")){
    invResponse(200, ["status" => true, "message" => "Vendor deleted"]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
