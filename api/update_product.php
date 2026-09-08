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
$id = invRequestId($data);

if(empty($data['name'])){
    invResponse(400, ["status" => false, "message" => "Product name is required"]);
}

$role = $decodedToken['data']['role'] ?? '';
$salon_id = $decodedToken['data']['salon_id'] ?? null;

if($role === "super_admin"){
    $existing = mysqli_query($conn, "SELECT * FROM products WHERE id='$id'");
} else {
    $salonIdEsc = invEscape($conn, $salon_id);
    $existing = mysqli_query($conn, "SELECT * FROM products WHERE id='$id' AND salon_id='$salonIdEsc'");
}

if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Product not found"]);
}

$product = mysqli_fetch_assoc($existing);

$name = invEscape($conn, $data['name']);
$unit = in_array($data['unit'] ?? 'PCS', ["PCS", "ML", "GM", "KG", "L", "BOX", "BOTTLE", "TUBE"], true) ? $data['unit'] : "PCS";
$category = invEscape($conn, $data['category'] ?? '');
$sku = invEscape($conn, $data['sku'] ?? '');
$costPrice = is_numeric($data['cost_price'] ?? null) ? floatval($data['cost_price']) : 0;
$sellingPrice = is_numeric($data['selling_price'] ?? null) ? floatval($data['selling_price']) : 0;
$lowStockAlert = is_numeric($data['low_stock_alert'] ?? null) ? floatval($data['low_stock_alert']) : 0;
$isRetail = array_key_exists('is_retail_product', $data) ? (!empty($data['is_retail_product']) ? 1 : 0) : (int)$product['is_retail_product'];
$status = array_key_exists('status', $data) ? (!empty($data['status']) ? 1 : 0) : (int)$product['status'];
$brandId = array_key_exists('brand_id', $data) ? (!empty($data['brand_id']) ? intval($data['brand_id']) : null) : $product['brand_id'];

// Duplicate-name check (excluding this row)
$salonIdForCheck = $product['salon_id'];
$check = mysqli_query($conn, "SELECT id FROM products WHERE salon_id='$salonIdForCheck' AND LOWER(name)=LOWER('$name') AND id != '$id' LIMIT 1");
if($check && mysqli_num_rows($check) > 0){
    invResponse(409, ["status" => false, "message" => "Product with this name already exists"]);
}

$sql = "UPDATE products SET
    name='$name',
    category=" . ($category !== '' ? "'$category'" : "NULL") . ",
    sku=" . ($sku !== '' ? "'$sku'" : "NULL") . ",
    unit='$unit',
    brand_id=" . ($brandId ? "'$brandId'" : "NULL") . ",
    cost_price='$costPrice',
    selling_price='$sellingPrice',
    low_stock_alert='$lowStockAlert',
    is_retail_product='$isRetail',
    status='$status'
    WHERE id='$id'";

if(mysqli_query($conn, $sql)){
    invResponse(200, [
        "status" => true,
        "message" => "Product updated successfully",
        "real_id" => $id
    ]);
}

invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);

?>
