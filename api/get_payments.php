<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("membership_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

// Keep the normal payments table as the source for cash/card/etc. payments.
// Membership payments are stored as membership_transactions when a job
// invoice is created, so they are merged below as payment records too.
$sql = "SELECT p.*, inv.customer_name, inv.customer_phone, inv.invoice_code AS real_invoice_code, inv.job_cart_id,
               s.salon_name AS salon_name
        FROM payments p
        LEFT JOIN invoices inv ON inv.id = p.invoice_id
        LEFT JOIN salons s ON s.id = p.salon_id
        WHERE 1=1";

if($salonId !== null){
    $salonEsc = invEscape($conn, $salonId);
    $sql .= " AND p.salon_id='$salonEsc'";
}

$sql .= " ORDER BY p.paid_at DESC, p.id DESC";

$result = mysqli_query($conn, $sql);
if(!$result){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

$data = [];
while($row = mysqli_fetch_assoc($result)){
    $row['real_id'] = (int)$row['id'];
    // Prefer the invoice's actual stored code; only fall back to the
    // generic INV-00017 style if for some reason it's missing.
    $row['invoice_code'] = !empty($row['real_invoice_code'])
        ? $row['real_invoice_code']
        : "INV-" . str_pad((int)$row['invoice_id'], 5, "0", STR_PAD_LEFT);
    $row['payment_source'] = 'REGULAR';
    $data[] = $row;
}

// -------------------------------------------------------------------------
// Membership-funded jobs
// -------------------------------------------------------------------------
// A prepaid membership deduction is intentionally NOT inserted into the
// payments table because it is a wallet debit, not a cash/card transaction.
// It is nevertheless a real payment against the invoice and must therefore
// appear in Billing & Payments -> Payments. Build a virtual payment row from
// the auditable membership_transactions record so a fully membership-paid
// invoice is visible in the Payments tab without double-counting the money.
// -------------------------------------------------------------------------
membership_ensure_wallet_transaction_table($conn);

$membershipSql = "SELECT
                    mt.id AS membership_transaction_id,
                    mt.salon_id,
                    mt.invoice_id,
                    mt.amount,
                    mt.created_at AS paid_at,
                    mt.note,
                    mt.customer_id,
                    inv.customer_name,
                    inv.customer_phone,
                    inv.invoice_code AS real_invoice_code,
                    inv.job_cart_id,
                    cm.membership_name,
                    s.salon_name AS salon_name
                 FROM membership_transactions mt
                 INNER JOIN invoices inv ON inv.id = mt.invoice_id
                 LEFT JOIN customer_memberships cm ON cm.id = mt.customer_membership_id
                 WHERE mt.transaction_type='DEBIT'
                   AND mt.invoice_id IS NOT NULL
                   AND mt.amount > 0";

if($salonId !== null){
    $membershipSql .= " AND mt.salon_id='" . invEscape($conn, $salonId) . "'";
}

$membershipSql .= " ORDER BY mt.created_at DESC, mt.id DESC";

$membershipResult = mysqli_query($conn, $membershipSql);
if(!$membershipResult){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

while($row = mysqli_fetch_assoc($membershipResult)){
    $invoiceId = (int)$row['invoice_id'];
    $row['real_id'] = -1 * (int)$row['membership_transaction_id'];
    $row['invoice_code'] = !empty($row['real_invoice_code'])
        ? $row['real_invoice_code']
        : "INV-" . str_pad($invoiceId, 5, "0", STR_PAD_LEFT);
    $row['method'] = 'MEMBERSHIP';
    $row['reference_no'] = 'Membership Wallet';
    $row['payment_source'] = 'MEMBERSHIP';
    $row['membership_name'] = $row['membership_name'] ?? '';
    $data[] = $row;
}

// Payments and membership debits are different tables, so normalize their
// timestamps and sort the combined result exactly like a normal payment list.
usort($data, function($a, $b){
    $at = strtotime((string)($a['paid_at'] ?? '')) ?: 0;
    $bt = strtotime((string)($b['paid_at'] ?? '')) ?: 0;
    if($at === $bt){
        return ((int)($b['real_id'] ?? 0)) <=> ((int)($a['real_id'] ?? 0));
    }
    return $bt <=> $at;
});

echo json_encode(["status" => true, "data" => $data]);

?>
