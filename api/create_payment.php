<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$invoiceId = invRequestId($data, ["invoice_id"]);

$amount = (float)($data['amount'] ?? 0);
$method = invEscape($conn, $data['method'] ?? 'CASH');
$referenceNo = invEscape($conn, $data['reference_no'] ?? '');
$note = invEscape($conn, $data['note'] ?? '');
$paidAt = invEscape($conn, $data['paid_at'] ?? date('Y-m-d H:i:s'));

if($amount <= 0){
    invResponse(400, ["status" => false, "message" => "Enter a valid payment amount"]);
}
if($paidAt === '' || !strtotime($paidAt)){
    $paidAt = date('Y-m-d H:i:s');
}

$sql = "SELECT * FROM invoices WHERE id='$invoiceId'";
if($salonId !== null) $sql .= " AND salon_id='$salonId'";
$result = mysqli_query($conn, $sql);
if(!$result || mysqli_num_rows($result) === 0){
    invResponse(404, ["status" => false, "message" => "Invoice not found"]);
}
$invoice = mysqli_fetch_assoc($result);

if($invoice['payment_status'] === 'CANCELLED'){
    invResponse(409, ["status" => false, "message" => "This invoice is cancelled"]);
}
if($invoice['payment_status'] === 'PAID'){
    invResponse(409, ["status" => false, "message" => "This invoice is already fully paid"]);
}

// GST is required on every payment (set/changed here from the Record
// Payment form). Recalculate tax_amount / total_amount / balance_amount
// from the (unchanged) subtotal before validating the payment amount, so
// "amount cannot exceed balance" checks against the up-to-date total.
$gstNumberRaw = trim((string)($data['gst_number'] ?? ''));
$gstPercentRaw = $data['gst_percent'] ?? '';
$allowedGstPercents = ["5", "12", "18"];

if($gstNumberRaw === ''){
    invResponse(400, ["status" => false, "message" => "GST number is required"]);
}
if(!preg_match('/^[0-9A-Za-z]{15}$/', $gstNumberRaw)){
    invResponse(400, ["status" => false, "message" => "GST number must be 15 characters"]);
}
if(!in_array((string)$gstPercentRaw, $allowedGstPercents, true)){
    invResponse(400, ["status" => false, "message" => "GST % must be 5, 12 or 18"]);
}

$gstPercent = (float)$gstPercentRaw;
$gstNumber = invEscape($conn, $gstNumberRaw);
$subtotal = (float)$invoice['subtotal_amount'];

$discount = isset($data['discount_amount']) ? (float)$data['discount_amount'] : (float)$invoice['discount_amount'];
if($discount < 0){
    invResponse(400, ["status" => false, "message" => "Discount cannot be negative"]);
}
if($discount > $subtotal){
    invResponse(400, ["status" => false, "message" => "Discount cannot be more than the subtotal"]);
}

$discountedSubtotal = max(0, $subtotal - $discount);
$taxAmount = round($discountedSubtotal * $gstPercent / 100, 2);
$totalAmount = $discountedSubtotal + $taxAmount;

mysqli_query($conn, "
    UPDATE invoices
    SET gst_number='$gstNumber',
        gst_percent='$gstPercent',
        discount_amount='$discount',
        tax_amount='$taxAmount',
        total_amount='$totalAmount',
        balance_amount=GREATEST('$totalAmount' - paid_amount, 0)
    WHERE id='$invoiceId'
");

// Re-read so the balance check right below uses the just-updated total.
$invoice = mysqli_fetch_assoc(mysqli_query($conn, "SELECT * FROM invoices WHERE id='$invoiceId'"));

$balance = (float)$invoice['balance_amount'];
if($amount > $balance + 0.01){
    invResponse(400, ["status" => false, "message" => "Amount cannot be more than the balance due (" . number_format($balance, 2) . ")"]);
}

$createdBy = (int)($decodedToken['data']['user_id'] ?? 0);
$createdByValue = $createdBy ? "'$createdBy'" : "NULL";

mysqli_query($conn, "
    INSERT INTO payments (salon_id, invoice_id, amount, method, reference_no, paid_at, note, created_by)
    VALUES ('{$invoice['salon_id']}', '$invoiceId', '$amount', '$method', '$referenceNo', '$paidAt', '$note', $createdByValue)
");

$newPaid = (float)$invoice['paid_amount'] + $amount;
$newBalance = max(0, (float)$invoice['total_amount'] - $newPaid);
$newStatus = $newBalance <= 0.01 ? 'PAID' : 'PARTIAL';

mysqli_query($conn, "
    UPDATE invoices
    SET paid_amount='$newPaid', balance_amount='$newBalance', payment_status='$newStatus'
    WHERE id='$invoiceId'
");

echo json_encode([
    "status" => true,
    "message" => "Payment recorded",
    "data" => ["payment_status" => $newStatus, "balance_amount" => $newBalance]
]);

?>
