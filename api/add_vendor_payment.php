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

$vendorId = !empty($data['vendor_id']) ? intval($data['vendor_id']) : 0;
$purchaseId = !empty($data['purchase_id']) ? intval($data['purchase_id']) : null;
$branchId = !empty($data['branch_id']) ? intval($data['branch_id']) : null;
$amount = is_numeric($data['amount'] ?? null) ? floatval($data['amount']) : null;

$methods = ["CASH", "UPI", "GPAY", "PAYTM", "PHONEPE", "CARD", "BANK_TRANSFER", "CHEQUE", "OTHER"];
$method = $data['payment_method'] ?? 'CASH';

if(!$vendorId || !in_array($method, $methods, true)){
    invResponse(400, ["status" => false, "message" => "Salon, vendor and a valid payment method are required"]);
}

if($amount === null || $amount <= 0){
    invResponse(400, ["status" => false, "message" => "Payment amount must be greater than zero"]);
}

/* ---------------- VENDOR ---------------- */

$vendorResult = mysqli_query($conn, "SELECT * FROM vendors WHERE id='$vendorId' AND salon_id='$salonId' LIMIT 1");
if(!$vendorResult || mysqli_num_rows($vendorResult) === 0){
    invResponse(404, ["status" => false, "message" => "Vendor not found"]);
}
$vendor = mysqli_fetch_assoc($vendorResult);
if(!$vendor['status']){
    invResponse(400, ["status" => false, "message" => "Vendor is inactive"]);
}

/* ---------------- BRANCH ---------------- */

if($branchId){
    $branchCheck = mysqli_query($conn, "SELECT id FROM branches WHERE id='$branchId' AND salon_id='$salonId' LIMIT 1");
    if(!$branchCheck || mysqli_num_rows($branchCheck) === 0){
        invResponse(400, ["status" => false, "message" => "Invalid branch for this salon"]);
    }
}

/* ---------------- PURCHASE (optional) ---------------- */

$purchase = null;
if($purchaseId){
    $purchaseResult = mysqli_query(
        $conn,
        "SELECT * FROM product_purchases WHERE id='$purchaseId' AND salon_id='$salonId' AND vendor_id='$vendorId' LIMIT 1"
    );
    if(!$purchaseResult || mysqli_num_rows($purchaseResult) === 0){
        invResponse(404, ["status" => false, "message" => "Purchase was not found for this vendor and salon"]);
    }
    $purchase = mysqli_fetch_assoc($purchaseResult);

    if($branchId && !empty($purchase['branch_id']) && (int)$purchase['branch_id'] !== $branchId){
        invResponse(400, ["status" => false, "message" => "Payment branch must match the purchase branch"]);
    }

    if($amount > floatval($purchase['balance_amount'])){
        invResponse(400, ["status" => false, "message" => "Payment amount cannot exceed purchase balance"]);
    }
}

$paymentDate = !empty($data['payment_date']) ? $data['payment_date'] : date("Y-m-d");
if(!strtotime($paymentDate)){
    invResponse(400, ["status" => false, "message" => "Invalid payment date"]);
}
$paymentDateSql = date("Y-m-d", strtotime($paymentDate));

$referenceNo = !empty($data['reference_no']) ? invEscape($conn, $data['reference_no']) : null;
$note = !empty($data['note']) ? invEscape($conn, $data['note']) : null;
$createdById = $decodedToken['data']['user_id'] ?? null;

$paymentBranchId = $branchId ?: (!empty($purchase['branch_id']) ? (int)$purchase['branch_id'] : null);

mysqli_begin_transaction($conn);

try {
    $branchSql = $paymentBranchId ? "'$paymentBranchId'" : "NULL";
    $purchaseSql = $purchaseId ? "'$purchaseId'" : "NULL";
    $referenceSql = $referenceNo !== null ? "'$referenceNo'" : "NULL";
    $noteSql = $note !== null ? "'$note'" : "NULL";
    $createdBySql = $createdById ? "'" . intval($createdById) . "'" : "NULL";

    $ok = mysqli_query(
        $conn,
        "INSERT INTO vendor_payments
        (salon_id, branch_id, vendor_id, purchase_id, amount, payment_method, payment_date, reference_no, note, created_by_id)
        VALUES
        ('$salonId', $branchSql, '$vendorId', $purchaseSql, '$amount', '$method', '$paymentDateSql', $referenceSql, $noteSql, $createdBySql)"
    );

    if(!$ok){
        throw new Exception(mysqli_error($conn));
    }

    $paymentId = mysqli_insert_id($conn);

    if($purchase){
        // Guard against a race condition: only apply if balance still covers this amount
        $ok = mysqli_query(
            $conn,
            "UPDATE product_purchases
             SET paid_amount = paid_amount + '$amount',
                 balance_amount = balance_amount - '$amount'
             WHERE id='{$purchase['id']}' AND balance_amount >= '$amount'"
        );

        if(!$ok || mysqli_affected_rows($conn) !== 1){
            throw new Exception("Purchase balance changed; retry the payment");
        }

        $updatedPurchase = mysqli_fetch_assoc(
            mysqli_query($conn, "SELECT paid_amount, balance_amount FROM product_purchases WHERE id='{$purchase['id']}'")
        );

        $newBalance = floatval($updatedPurchase['balance_amount']);
        $newPaid = floatval($updatedPurchase['paid_amount']);

        $newStatus = $newBalance <= 0 ? "PAID" : ($newPaid > 0 ? "PARTIALLY_PAID" : "UNPAID");

        mysqli_query(
            $conn,
            "UPDATE product_purchases SET payment_status='$newStatus' WHERE id='{$purchase['id']}'"
        );
    }

    mysqli_commit($conn);

    invResponse(201, [
        "status" => true,
        "message" => "Vendor payment recorded successfully",
        "real_id" => $paymentId
    ]);

} catch (Exception $e){
    mysqli_rollback($conn);
    invResponse(409, ["status" => false, "message" => $e->getMessage() ?: "Internal server error"]);
}

?>
