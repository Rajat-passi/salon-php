<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$invoiceId = invRequestId($data, ["invoice_id", "id"]);

$sql = "SELECT * FROM invoices WHERE id='$invoiceId'";
if($salonId !== null) $sql .= " AND salon_id='$salonId'";
$result = mysqli_query($conn, $sql);
if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Invoice not found"]);
}
$invoice = mysqli_fetch_assoc($result);

if($invoice['payment_status'] !== 'UNPAID'){
    invResponse(409, ["status" => false, "message" => "Only unpaid invoices (with no payments recorded) can be cancelled"]);
}

membership_ensure_customer_table($conn);
membership_ensure_wallet_transaction_table($conn);
$invCol = mysqli_query($conn, "SHOW COLUMNS FROM `invoices` LIKE 'membership_used_amount'");
if(!$invCol || mysqli_num_rows($invCol) === 0){ mysqli_query($conn, "ALTER TABLE `invoices` ADD COLUMN `membership_used_amount` DECIMAL(12,2) NOT NULL DEFAULT 0"); }

$membershipUsed = isset($invoice['membership_used_amount']) ? (float)$invoice['membership_used_amount'] : 0.0;
$jobCartId = (int)($invoice['job_cart_id'] ?? 0);

mysqli_begin_transaction($conn);
try {
    if($membershipUsed > 0 && $jobCartId > 0){
        $txResult = mysqli_query($conn, "SELECT * FROM membership_transactions WHERE invoice_id='$invoiceId' AND transaction_type='DEBIT' ORDER BY id DESC LIMIT 1 FOR UPDATE");
        if($txResult && mysqli_num_rows($txResult) > 0){
            $tx = mysqli_fetch_assoc($txResult);
            $membershipId = (int)$tx['customer_membership_id'];
            $mResult = mysqli_query($conn, "SELECT * FROM customer_memberships WHERE id='$membershipId' FOR UPDATE");
            if($mResult && mysqli_num_rows($mResult) > 0){
                $m = mysqli_fetch_assoc($mResult);
                $currentBalance = max(0, (float)($m['balance_amount'] ?? 0));
                $newBalance = round($currentBalance + $membershipUsed, 2);
                $usedSoFar = max(0, (float)($m['used_amount'] ?? 0) - $membershipUsed);
                mysqli_query($conn, "UPDATE customer_memberships SET balance_amount='$newBalance', used_amount='$usedSoFar', updated_at=NOW() WHERE id='$membershipId'");
                $note = invEscape($conn, "Refund for cancelled invoice {$invoice['invoice_code']}");
                mysqli_query($conn, "INSERT INTO membership_transactions (salon_id, customer_membership_id, customer_id, job_cart_id, invoice_id, transaction_type, amount, balance_before, balance_after, note) VALUES ('{$invoice['salon_id']}', '$membershipId', '{$m['customer_id']}', '$jobCartId', '$invoiceId', 'CREDIT', '$membershipUsed', '$currentBalance', '$newBalance', '$note')");
            }
        }
    }

    $updated = mysqli_query($conn, "UPDATE invoices SET payment_status='CANCELLED' WHERE id='$invoiceId'");
    if(!$updated) throw new Exception(mysqli_error($conn));
    mysqli_commit($conn);
    echo json_encode(["status" => true, "message" => "Invoice cancelled and membership amount refunded"]);
} catch(Throwable $e) {
    mysqli_rollback($conn);
    invResponse(500, ["status" => false, "message" => $e->getMessage()]);
}

?>
