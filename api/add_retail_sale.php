<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("commission_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user"]);

$data = invReadJson();
if(!commissionEnsureSchema($conn)){ invResponse(500, ["status"=>false,"message"=>"Could not prepare staff commission feature"]); }

$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
invRequireSalonId($salonId);

if(empty($data['items']) || !is_array($data['items'])){
    invResponse(400, ["status" => false, "message" => "At least one retail sale item is required"]);
}

$paymentMethods = ["CASH", "UPI", "GPAY", "PAYTM", "PHONEPE", "CARD", "BANK_TRANSFER", "CHEQUE", "OTHER"];
$paymentMethod = $data['payment_method'] ?? 'CASH';

if(!in_array($paymentMethod, $paymentMethods, true)){
    invResponse(400, ["status" => false, "message" => "Invalid payment method"]);
}

/* ---------------- BRANCH ---------------- */

$role = $decodedToken['data']['role'] ?? '';
$tokenBranchId = intval($decodedToken['data']['branch_id'] ?? 0);

if($role === "user" && $tokenBranchId > 0){
    $branchId = $tokenBranchId;
}else{
    $branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;
}

if($branchId){
    $branchCheck = mysqli_query($conn, "SELECT id FROM branches WHERE id='$branchId' AND salon_id='$salonId' LIMIT 1");
    if(!$branchCheck || mysqli_num_rows($branchCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid branch for this salon"]);
    }
}

/* ---------------- CUSTOMER (optional) ---------------- */

$customerId = !empty($data['customer_id']) ? intval($data['customer_id']) : null;

if($customerId){
    $customerCheck = mysqli_query($conn, "SELECT id FROM customers WHERE id='$customerId' AND salon_id='$salonId' LIMIT 1");
    if(!$customerCheck || mysqli_num_rows($customerCheck) === 0){
        invResponse(404, ["status" => false, "message" => "Customer not found"]);
    }
}

/* ---------------- ITEMS VALIDATION ---------------- */

$items = [];
$seenProductIds = [];

foreach($data['items'] as $item){
    $productId = intval($item['product_id'] ?? 0);
    $quantity = is_numeric($item['quantity'] ?? null) ? floatval($item['quantity']) : null;
    $unitPrice = is_numeric($item['unit_price'] ?? null) ? floatval($item['unit_price']) : null;
    $staffId = !empty($item['staff_id']) ? intval($item['staff_id']) : null;

    if(!$productId || $quantity === null || $quantity <= 0 || $unitPrice === null || $unitPrice < 0){
        invResponse(400, ["status" => false, "message" => "Sale quantities must be positive and prices non-negative"]);
    }

    if(in_array($productId, $seenProductIds, true)){
        invResponse(400, ["status" => false, "message" => "Each product may appear only once per sale"]);
    }
    $seenProductIds[] = $productId;
    if($staffId){
        $staffRate = commissionRate($conn,$staffId,$salonId);
        if($staffRate === null) invResponse(400, ["status"=>false,"message"=>"Invalid or inactive staff selected for a product line"]);
    } else { $staffRate = 0.0; }
    $items[] = ["product_id" => $productId, "quantity" => $quantity, "unit_price" => $unitPrice, "staff_id" => $staffId, "commission_percent" => $staffRate];
}

/* ---------------- VALIDATE PRODUCTS ---------------- */

$products = [];
foreach($items as $item){
    $pid = $item['product_id'];
    $productResult = mysqli_query($conn, "SELECT * FROM products WHERE id='$pid' AND salon_id='$salonId' LIMIT 1");
    if(!$productResult || mysqli_num_rows($productResult) === 0){
        invResponse(404, ["status" => false, "message" => "One or more products were not found"]);
    }
    $product = mysqli_fetch_assoc($productResult);

    if(!$product['status']){
        invResponse(400, ["status" => false, "message" => "Inactive products cannot be sold"]);
    }
    if($branchId && !empty($product['branch_id']) && (int)$product['branch_id'] !== $branchId){
        invResponse(400, ["status" => false, "message" => "A product does not belong to the selected branch"]);
    }
    if(floatval($product['current_stock']) < $item['quantity']){
        invResponse(400, ["status" => false, "message" => "Insufficient stock for " . $product['name']]);
    }

    $products[$pid] = $product;
}

/* ---------------- TOTALS ---------------- */

$subtotal = 0;
foreach($items as $item){
    $subtotal += $item['quantity'] * $item['unit_price'];
}
$subtotal = round($subtotal, 2);

$discount = is_numeric($data['discount_amount'] ?? null) ? floatval($data['discount_amount']) : 0;

if($discount < 0){
    invResponse(400, ["status" => false, "message" => "Discount must be non-negative"]);
}
if($discount > $subtotal){
    invResponse(400, ["status" => false, "message" => "Discount cannot exceed subtotal"]);
}

$total = round($subtotal - $discount, 2);

/* ---------------- OTHER FIELDS ---------------- */

$saleDate = !empty($data['sale_date']) ? $data['sale_date'] : date("Y-m-d");
if(!strtotime($saleDate)){
    invResponse(400, ["status" => false, "message" => "Invalid sale date"]);
}
$saleDateSql = date("Y-m-d", strtotime($saleDate));

$note = !empty($data['note']) ? invEscape($conn, $data['note']) : null;
$createdById = $decodedToken['data']['user_id'] ?? null;

mysqli_begin_transaction($conn);

try {
    $branchSql = $branchId ? "'$branchId'" : "NULL";
    $customerSql = $customerId ? "'$customerId'" : "NULL";
    $noteSql = $note !== null ? "'$note'" : "NULL";
    $createdBySql = $createdById ? "'" . intval($createdById) . "'" : "NULL";

    $ok = mysqli_query(
        $conn,
        "INSERT INTO retail_sales
        (sale_code, salon_id, branch_id, customer_id, sale_date, subtotal_amount, discount_amount, total_amount, payment_method, note, created_by_id)
        VALUES
        ('PENDING', '$salonId', $branchSql, $customerSql, '$saleDateSql', '$subtotal', '$discount', '$total', '$paymentMethod', $noteSql, $createdBySql)"
    );

    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $saleId = mysqli_insert_id($conn);
    $saleCode = invCode("RET", $saleId);
    mysqli_query($conn, "UPDATE retail_sales SET sale_code='$saleCode' WHERE id='$saleId'");

    foreach($items as $item){
        $pid = $item['product_id'];
        $quantity = $item['quantity'];
        $unitPrice = $item['unit_price'];
        $totalPrice = round($quantity * $unitPrice, 2);
        $discountShare = $subtotal > 0 ? round($discount * ($totalPrice / $subtotal), 2) : 0.0;
        $baseAmount = round(max(0, $totalPrice - $discountShare), 2);
        $staffId = !empty($item['staff_id']) ? (int)$item['staff_id'] : null;
        $commissionPercent = (float)($item['commission_percent'] ?? 0);
        $commissionAmount = $staffId ? round($baseAmount * $commissionPercent / 100, 2) : 0.0;
        $staffSql = $staffId ? (string)$staffId : 'NULL';

        $ok = mysqli_query(
            $conn,
            "INSERT INTO retail_sale_items
            (sale_id, product_id, quantity, unit_price, total_price, staff_id, commission_percent, commission_amount)
            VALUES
            ('$saleId', '$pid', '$quantity', '$unitPrice', '$totalPrice', $staffSql, '$commissionPercent', '$commissionAmount')"
        );

        if(!$ok){
            throw new Exception(mysqli_error($conn));
        }
        $saleItemId = mysqli_insert_id($conn);
        if($staffId && $commissionAmount > 0){
            $commissionInserted = mysqli_query($conn, "INSERT INTO staff_commissions (salon_id,staff_id,source_type,source_id,source_item_id,sale_date,base_amount,commission_percent,commission_amount,status,created_by) VALUES ('$salonId','$staffId','PRODUCT','$saleId','$saleItemId','$saleDateSql','$baseAmount','$commissionPercent','$commissionAmount','PENDING'," . ($createdById ? intval($createdById) : 'NULL') . ") ON DUPLICATE KEY UPDATE commission_percent=VALUES(commission_percent),commission_amount=VALUES(commission_amount),base_amount=VALUES(base_amount)");
            if(!$commissionInserted) throw new Exception(mysqli_error($conn));
        }

        // Decrease stock (opposite of purchase)
        $stockBefore = floatval($products[$pid]['current_stock']);
        $stockAfter = $stockBefore - $quantity;

        $ok = mysqli_query(
            $conn,
            "UPDATE products SET current_stock = current_stock - '$quantity' WHERE id='$pid'"
        );

        if(!$ok){
            throw new Exception(mysqli_error($conn));
        }

        mysqli_query(
            $conn,
            "INSERT INTO stock_movements
            (salon_id, branch_id, product_id, type, quantity, stock_before, stock_after, reason)
            VALUES
            ('$salonId', " . ($branchId ? "'$branchId'" : "NULL") . ", '$pid', 'RETAIL_SALE', '-$quantity', '$stockBefore', '$stockAfter', 'Retail sale')"
        );

        invCheckLowStock($conn, $pid);
    }

    mysqli_commit($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Retail sale saved and stock decreased.",
        "real_id" => $saleId,
        "sale_code" => $saleCode,
        "total_amount" => $total,
        "commission_total" => round(array_sum(array_map(function($i) use ($subtotal,$discount){ $gross=$i['quantity']*$i['unit_price']; $share=$subtotal>0?$discount*($gross/$subtotal):0; return $i['staff_id'] ? max(0,$gross-$share)*$i['commission_percent']/100 : 0; }, $items)),2)
    ]);

} catch (Exception $e){
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => "Internal server error"]);
}

?>
