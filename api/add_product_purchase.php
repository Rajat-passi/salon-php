<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = invReadJson();

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

if(empty($data['items']) || !is_array($data['items'])){
    invResponse(400, ["status" => false, "message" => "At least one purchase item is required"]);
}

/* ---------------- BRANCH ---------------- */

$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;

if($branchId){
    $branchCheck = mysqli_query($conn, "SELECT id FROM branches WHERE id='$branchId' AND salon_id='$salonId' LIMIT 1");
    if(!$branchCheck || mysqli_num_rows($branchCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid branch for this salon"]);
    }
}

/* ---------------- VENDOR ---------------- */

$vendorId = !empty($data['vendor_id']) ? intval($data['vendor_id']) : null;
$vendor = null;

if($vendorId){
    $vendorResult = mysqli_query($conn, "SELECT * FROM vendors WHERE id='$vendorId' AND salon_id='$salonId' LIMIT 1");
    if(!$vendorResult || mysqli_num_rows($vendorResult) === 0){
        invResponse(404, ["status" => false, "message" => "Vendor not found"]);
    }
    $vendor = mysqli_fetch_assoc($vendorResult);
    if(!$vendor['status']){
        invResponse(400, ["status" => false, "message" => "Vendor is inactive"]);
    }
}

/* ---------------- ITEMS VALIDATION ---------------- */

$items = [];
$seenProductIds = [];

foreach($data['items'] as $item){
    $productId = intval($item['product_id'] ?? 0);
    $quantity = is_numeric($item['quantity'] ?? null) ? floatval($item['quantity']) : null;
    $unitCost = is_numeric($item['unit_cost'] ?? null) ? floatval($item['unit_cost']) : null;

    if(!$productId || $quantity === null || $quantity <= 0 || $unitCost === null || $unitCost < 0){
        invResponse(400, ["status" => false, "message" => "Purchase quantities must be positive and unit costs non-negative"]);
    }

    if(in_array($productId, $seenProductIds, true)){
        invResponse(400, ["status" => false, "message" => "Each product may appear only once per purchase"]);
    }
    $seenProductIds[] = $productId;

    $items[] = ["product_id" => $productId, "quantity" => $quantity, "unit_cost" => $unitCost];
}

/* ---------------- VALIDATE PRODUCTS BELONG TO SALON/BRANCH ---------------- */

$products = [];
foreach($items as $item){
    $pid = $item['product_id'];
    $productResult = mysqli_query($conn, "SELECT * FROM products WHERE id='$pid' AND salon_id='$salonId' LIMIT 1");
    if(!$productResult || mysqli_num_rows($productResult) === 0){
        invResponse(404, ["status" => false, "message" => "One or more products were not found"]);
    }
    $product = mysqli_fetch_assoc($productResult);

    if($branchId && !empty($product['branch_id']) && (int)$product['branch_id'] !== $branchId){
        invResponse(400, ["status" => false, "message" => "A product does not belong to the selected branch"]);
    }

    $products[$pid] = $product;
}

/* ---------------- OTHER FIELDS ---------------- */

$purchaseDate = !empty($data['purchase_date']) ? $data['purchase_date'] : date("Y-m-d");
if(!strtotime($purchaseDate)){
    invResponse(400, ["status" => false, "message" => "Invalid purchase date"]);
}
$purchaseDateSql = date("Y-m-d", strtotime($purchaseDate));

$supplierName = !empty($data['supplier_name']) ? invEscape($conn, $data['supplier_name']) : ($vendor['name'] ?? null);
$supplierPhone = !empty($data['supplier_phone']) ? invEscape($conn, $data['supplier_phone']) : ($vendor['phone'] ?? null);
$invoiceNo = !empty($data['invoice_no']) ? invEscape($conn, $data['invoice_no']) : null;
$note = !empty($data['note']) ? invEscape($conn, $data['note']) : null;

/* ---------------- TOTALS ---------------- */

$total = 0;
foreach($items as $item){
    $total += $item['quantity'] * $item['unit_cost'];
}
$total = round($total, 2);

$createdById = $decodedToken['data']['user_id'] ?? null;

mysqli_begin_transaction($conn);

try {
    $branchSql = $branchId ? "'$branchId'" : "NULL";
    $vendorSql = $vendorId ? "'$vendorId'" : "NULL";
    $supplierNameSql = $supplierName !== null ? "'$supplierName'" : "NULL";
    $supplierPhoneSql = $supplierPhone !== null ? "'$supplierPhone'" : "NULL";
    $invoiceNoSql = $invoiceNo !== null ? "'$invoiceNo'" : "NULL";
    $noteSql = $note !== null ? "'$note'" : "NULL";
    $createdBySql = $createdById ? "'" . intval($createdById) . "'" : "NULL";

    $ok = mysqli_query(
        $conn,
        "INSERT INTO product_purchases
        (purchase_code, salon_id, branch_id, vendor_id, supplier_name, supplier_phone, invoice_no, purchase_date,
         subtotal_amount, total_amount, paid_amount, balance_amount, payment_status, note, created_by_id)
        VALUES
        ('PENDING', '$salonId', $branchSql, $vendorSql, $supplierNameSql, $supplierPhoneSql, $invoiceNoSql, '$purchaseDateSql',
         '$total', '$total', 0, '$total', 'UNPAID', $noteSql, $createdBySql)"
    );

    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $purchaseId = mysqli_insert_id($conn);
    $purchaseCode = invCode("PUR", $purchaseId);
    mysqli_query($conn, "UPDATE product_purchases SET purchase_code='$purchaseCode' WHERE id='$purchaseId'");

    foreach($items as $item){
        $pid = $item['product_id'];
        $quantity = $item['quantity'];
        $unitCost = $item['unit_cost'];
        $totalCost = round($quantity * $unitCost, 2);

        $ok = mysqli_query(
            $conn,
            "INSERT INTO product_purchase_items
            (purchase_id, product_id, quantity, unit_cost, total_cost)
            VALUES
            ('$purchaseId', '$pid', '$quantity', '$unitCost', '$totalCost')"
        );

        if(!$ok){
            throw new Exception(mysqli_error($conn));
        }

        // Increase stock and refresh cost price, same as the reference app
        $stockBefore = floatval($products[$pid]['current_stock']);
        $stockAfter = $stockBefore + $quantity;

        $ok = mysqli_query(
            $conn,
            "UPDATE products SET
                current_stock = current_stock + '$quantity',
                cost_price = '$unitCost'
             WHERE id='$pid'"
        );

        if(!$ok){
            throw new Exception(mysqli_error($conn));
        }

        mysqli_query(
            $conn,
            "INSERT INTO stock_movements
            (salon_id, branch_id, product_id, type, quantity, stock_before, stock_after, reason)
            VALUES
            ('$salonId', " . ($branchId ? "'$branchId'" : "NULL") . ", '$pid', 'STOCK_IN', '$quantity', '$stockBefore', '$stockAfter', 'Purchase received')"
        );

        invCheckLowStock($conn, $pid);
    }

    mysqli_commit($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Purchase saved and stock increased.",
        "real_id" => $purchaseId,
        "purchase_code" => $purchaseCode,
        "total_amount" => $total
    ]);

} catch (Exception $e){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Internal server error"]);
}

?>
