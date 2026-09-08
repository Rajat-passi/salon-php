<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

$productId = !empty($data['product_id']) ? intval($data['product_id']) : 0;
$types = ["STOCK_IN", "STOCK_OUT", "USED_IN_SERVICE", "DAMAGED", "ADJUSTMENT", "RETURNED"];
$type = $data['type'] ?? '';
$quantity = is_numeric($data['quantity'] ?? null) ? floatval($data['quantity']) : null;
$reason = !empty($data['reason']) ? invEscape($conn, $data['reason']) : null;
$note = !empty($data['note']) ? invEscape($conn, $data['note']) : null;

if(!$productId || !in_array($type, $types, true) || $quantity === null || $quantity == 0){
    invResponse(400, ["status" => false, "message" => "Valid product, movement type and non-zero quantity are required"]);
}

if($type !== "ADJUSTMENT" && $quantity < 0){
    invResponse(400, ["status" => false, "message" => "Only ADJUSTMENT may use a negative quantity"]);
}

if(!$reason){
    invResponse(400, ["status" => false, "message" => "Reason is required"]);
}

$productResult = mysqli_query($conn, "SELECT * FROM products WHERE id='$productId' AND salon_id='$salonId' LIMIT 1");
if(!$productResult || mysqli_num_rows($productResult) === 0){
    invResponse(404, ["status" => false, "message" => "Product not found"]);
}
$product = mysqli_fetch_assoc($productResult);

// Direction: STOCK_IN/RETURNED increase, STOCK_OUT/USED_IN_SERVICE/DAMAGED decrease, ADJUSTMENT uses the signed value as-is
$delta = in_array($type, ["STOCK_IN", "RETURNED"], true) ? abs($quantity)
    : (in_array($type, ["STOCK_OUT", "USED_IN_SERVICE", "DAMAGED"], true) ? -abs($quantity) : $quantity);

$stockBefore = floatval($product['current_stock']);
$stockAfter = $stockBefore + $delta;

if($stockAfter < 0){
    invResponse(400, ["status" => false, "message" => "Movement would result in negative stock"]);
}

$branchId = $product['branch_id'] ? (int)$product['branch_id'] : null;
$createdById = $decodedToken['data']['user_id'] ?? null;

mysqli_begin_transaction($conn);

try {
    $ok = mysqli_query($conn, "UPDATE products SET current_stock='$stockAfter' WHERE id='$productId'");
    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $branchSql = $branchId ? "'$branchId'" : "NULL";
    $noteSql = $note !== null ? "'$note'" : "NULL";
    $createdBySql = $createdById ? "'" . intval($createdById) . "'" : "NULL";

    $ok = mysqli_query(
        $conn,
        "INSERT INTO stock_movements
        (salon_id, branch_id, product_id, type, quantity, stock_before, stock_after, reason, note, created_by_id)
        VALUES
        ('$salonId', $branchSql, '$productId', '$type', '$delta', '$stockBefore', '$stockAfter', '$reason', $noteSql, $createdBySql)"
    );

    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    if($delta < 0){
        invCheckLowStock($conn, $productId);
    }

    mysqli_commit($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Stock updated successfully",
        "stock_after" => $stockAfter
    ]);

} catch (Exception $e){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Internal server error"]);
}

?>
