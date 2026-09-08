<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();

if(!invEnsureProductGstColumn($conn)){
    invResponse(500, ["status" => false, "message" => "Unable to enable product GST field. Please run the supplied GST migration SQL."]);
}

if(empty($data['name'])){
    invResponse(400, ["status" => false, "message" => "Product name is required"]);
}

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$name = invEscape($conn, $data['name']);
$unit = in_array($data['unit'] ?? 'PCS', ["PCS", "ML", "GM", "KG", "L", "BOX", "BOTTLE", "TUBE"], true) ? $data['unit'] : "PCS";
$category = invEscape($conn, $data['category'] ?? '');
$sku = invEscape($conn, $data['sku'] ?? '');
$costPrice = is_numeric($data['cost_price'] ?? null) ? floatval($data['cost_price']) : 0;
$sellingPrice = is_numeric($data['selling_price'] ?? null) ? floatval($data['selling_price']) : 0;
$gstPercent = 18.00; // New products always use the fixed 18% GST rate.
$lowStockAlert = is_numeric($data['low_stock_alert'] ?? null) ? floatval($data['low_stock_alert']) : 0;
$currentStock = is_numeric($data['current_stock'] ?? null) ? floatval($data['current_stock']) : 0;
$isRetail = !empty($data['is_retail_product']) ? 1 : 0;

$check = mysqli_query($conn, "SELECT id FROM products WHERE salon_id='$salonId' AND LOWER(name)=LOWER('$name') LIMIT 1");

if($check && mysqli_num_rows($check) > 0){
    invResponse(409, ["status" => false, "message" => "Product with this name already exists"]);
}

$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;
$brandId = !empty($data['brand_id']) ? intval($data['brand_id']) : null;
$vendorId = !empty($data['vendor_id']) ? intval($data['vendor_id']) : null;

$sql = "INSERT INTO products
(salon_id, branch_id, brand_id, vendor_id, name, category, sku, unit, cost_price, selling_price, gst_percent, current_stock, low_stock_alert, is_retail_product, status)
VALUES
('$salonId', " .
    ($branchId ? "'$branchId'" : "NULL") . ", " .
    ($brandId ? "'$brandId'" : "NULL") . ", " .
    ($vendorId ? "'$vendorId'" : "NULL") . ", " .
    "'$name', " .
    ($category !== '' ? "'$category'" : "NULL") . ", " .
    ($sku !== '' ? "'$sku'" : "NULL") . ", " .
    "'$unit', '$costPrice', '$sellingPrice', '$gstPercent', '$currentStock', '$lowStockAlert', '$isRetail', 1)";

if(mysqli_query($conn, $sql)){
    $id = mysqli_insert_id($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Product added successfully",
        "real_id" => $id,
        "id" => $id,
        "name" => $data['name']
    ]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
