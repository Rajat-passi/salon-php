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

$existing = mysqli_query($conn, "SELECT * FROM reorder_suggestions WHERE id='$id' AND salon_id='$salonId' LIMIT 1");
if(!$existing || mysqli_num_rows($existing) === 0){
    invResponse(404, ["status" => false, "message" => "Reorder suggestion not found"]);
}
$suggestion = mysqli_fetch_assoc($existing);

// Idempotent: if already converted, just return the existing purchase
if($suggestion['status'] === "CONVERTED_TO_PURCHASE" && $suggestion['converted_purchase_id']){
    $existingPurchase = mysqli_query(
        $conn,
        "SELECT id, purchase_code FROM product_purchases WHERE id='{$suggestion['converted_purchase_id']}' LIMIT 1"
    );
    $purchase = $existingPurchase ? mysqli_fetch_assoc($existingPurchase) : null;

    invResponse(200, [
        "status" => true,
        "message" => "Purchase was already linked.",
        "data" => [
            "purchase_id" => $purchase['id'] ?? $suggestion['converted_purchase_id'],
            "purchase_code" => $purchase['purchase_code'] ?? null,
            "already_converted" => true
        ]
    ]);
}

if(!in_array($suggestion['status'], ["PENDING", "APPROVED"], true)){
    invResponse(400, ["status" => false, "message" => "Only pending or approved suggestions can be converted"]);
}

$productResult = mysqli_query($conn, "SELECT * FROM products WHERE id='{$suggestion['product_id']}' LIMIT 1");
if(!$productResult || mysqli_num_rows($productResult) === 0){
    invResponse(404, ["status" => false, "message" => "Product not found"]);
}
$product = mysqli_fetch_assoc($productResult);

$quantity = floatval($suggestion['suggested_quantity']);
$unitCost = floatval($product['cost_price']);
$total = round($quantity * $unitCost, 2);

$branchId = $suggestion['branch_id'] ? (int)$suggestion['branch_id'] : null;
$vendorId = $suggestion['vendor_id'] ? (int)$suggestion['vendor_id'] : null;
$createdById = $decodedToken['data']['user_id'] ?? null;

mysqli_begin_transaction($conn);

try {
    $branchSql = $branchId ? "'$branchId'" : "NULL";
    $vendorSql = $vendorId ? "'$vendorId'" : "NULL";
    $createdBySql = $createdById ? "'" . intval($createdById) . "'" : "NULL";

    $ok = mysqli_query(
        $conn,
        "INSERT INTO product_purchases
        (purchase_code, salon_id, branch_id, vendor_id, purchase_date, subtotal_amount, total_amount, paid_amount, balance_amount, payment_status, note, created_by_id)
        VALUES
        ('PENDING', '$salonId', $branchSql, $vendorSql, CURDATE(), '$total', '$total', 0, '$total', 'UNPAID',
         'Auto-created from reorder suggestion #$id', $createdBySql)"
    );

    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $purchaseId = mysqli_insert_id($conn);
    $purchaseCode = invCode("PUR", $purchaseId);
    mysqli_query($conn, "UPDATE product_purchases SET purchase_code='$purchaseCode' WHERE id='$purchaseId'");

    $ok = mysqli_query(
        $conn,
        "INSERT INTO product_purchase_items (purchase_id, product_id, quantity, unit_cost, total_cost)
         VALUES ('$purchaseId', '{$suggestion['product_id']}', '$quantity', '$unitCost', '$total')"
    );
    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $stockBefore = floatval($product['current_stock']);
    $stockAfter = $stockBefore + $quantity;

    $ok = mysqli_query($conn, "UPDATE products SET current_stock='$stockAfter' WHERE id='{$suggestion['product_id']}'");
    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    mysqli_query(
        $conn,
        "INSERT INTO stock_movements
        (salon_id, branch_id, product_id, type, quantity, stock_before, stock_after, reason, created_by_id)
        VALUES
        ('$salonId', $branchSql, '{$suggestion['product_id']}', 'STOCK_IN', '$quantity', '$stockBefore', '$stockAfter',
         'Reorder suggestion converted to purchase', $createdBySql)"
    );

    $ok = mysqli_query(
        $conn,
        "UPDATE reorder_suggestions SET status='CONVERTED_TO_PURCHASE', converted_purchase_id='$purchaseId' WHERE id='$id'"
    );
    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    invCheckLowStock($conn, $suggestion['product_id']);

    mysqli_commit($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Purchase created and stocked in.",
        "data" => [
            "purchase_id" => $purchaseId,
            "purchase_code" => $purchaseCode,
            "already_converted" => false
        ]
    ]);

} catch (Exception $e){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Internal server error"]);
}

?>
