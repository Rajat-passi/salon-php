<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("membership_helpers.php");
include("commission_helpers.php");
commissionEnsureSchema($conn);

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$jobCartId = (int)($_GET['job_cart_id'] ?? 0);

if($jobCartId <= 0){
    invResponse(400, ["status" => false, "message" => "Valid job cart ID is required"]);
}

// Self-heal the membership wallet + invoice schema on InfinityFree/shared hosting.
membership_ensure_table($conn);
membership_ensure_customer_table($conn);
membership_ensure_wallet_transaction_table($conn);

$invoiceColumnCheck = mysqli_query($conn, "SHOW COLUMNS FROM `invoices` LIKE 'membership_used_amount'");
if(!$invoiceColumnCheck || mysqli_num_rows($invoiceColumnCheck) === 0){
    mysqli_query($conn, "ALTER TABLE `invoices` ADD COLUMN `membership_used_amount` DECIMAL(12,2) NOT NULL DEFAULT 0");
}

// Lock the job cart while an invoice is being created. This prevents two
// browser tabs from charging the same membership balance twice.
mysqli_begin_transaction($conn);

try {
    $cartSql = "SELECT jc.*, c.name AS customer_name, c.phone AS customer_phone, sa.salon_name AS salon_name
                FROM job_carts jc
                LEFT JOIN customers c ON c.id = jc.customer_id
                LEFT JOIN salons sa ON sa.id = jc.salon_id
                WHERE jc.id='$jobCartId'";
    if($salonId !== null){
        $cartSql .= " AND jc.salon_id='$salonId'";
    }
    $cartSql .= " FOR UPDATE";

    $cartResult = mysqli_query($conn, $cartSql);
    if(!$cartResult || mysqli_num_rows($cartResult) === 0){
        throw new Exception("Job cart not found", 404);
    }
    $cart = mysqli_fetch_assoc($cartResult);

    // If the invoice already exists, do not touch the membership balance again.
    $existing = mysqli_query($conn, "SELECT * FROM invoices WHERE job_cart_id='$jobCartId' LIMIT 1");
    $invoice = $existing ? mysqli_fetch_assoc($existing) : null;
    if($invoice){
        mysqli_commit($conn);
        $salonRow = mysqli_fetch_assoc(mysqli_query($conn, "SELECT salon_name FROM salons WHERE id='{$invoice['salon_id']}'"));
        $invoice['salon_name'] = $salonRow['salon_name'] ?? '';
        $invoice['real_id'] = (int)$invoice['id'];
        if(empty($invoice['invoice_code'])){
            $invoice['invoice_code'] = invInvoiceCode($invoice['salon_name'], $invoice['invoice_date']);
        }
        $invoice['membership_used_amount'] = isset($invoice['membership_used_amount']) ? (float)$invoice['membership_used_amount'] : 0;
        $membershipTx = mysqli_query($conn, "SELECT balance_after FROM membership_transactions WHERE invoice_id='{$invoice['id']}' AND transaction_type='DEBIT' ORDER BY id DESC LIMIT 1");
        if($membershipTx && mysqli_num_rows($membershipTx) > 0){
            $txRow = mysqli_fetch_assoc($membershipTx);
            $invoice['membership_balance_after'] = (float)$txRow['balance_after'];
            $invoice['membership_payment_note'] = '₹'.number_format((float)$invoice['membership_used_amount'],2).' deducted from customer membership balance.';
        } else {
            $invoice['membership_balance_after'] = null;
            $invoice['membership_payment_note'] = null;
        }
        $itemsResult = mysqli_query($conn, "SELECT * FROM invoice_items WHERE invoice_id='{$invoice['id']}'");
        $items = [];
        while($row = mysqli_fetch_assoc($itemsResult)) $items[] = $row;
        $invoice['items'] = $items;
        echo json_encode(["status" => true, "data" => $invoice]);
        exit;
    }

    if($cart['status'] !== 'COMPLETED' && $cart['status'] !== 'CANCELLED'){
        throw new Exception("Invoice is only available once the job cart is completed or cancelled", 409);
    }

    $itemsResult = mysqli_query($conn, "SELECT * FROM job_cart_services WHERE job_cart_id='$jobCartId'");
    $services = [];
    $subtotal = 0.0;
    $taxAmount = 0.0;
    while($row = mysqli_fetch_assoc($itemsResult)){
        $qty = isset($row['qty']) ? max(1, (int)$row['qty']) : 1;
        $gstPercent = isset($row['gst_percent']) ? (float)$row['gst_percent'] : 0;
        $lineTotal = (float)$row['price'] * $qty;
        $row['qty'] = $qty;
        $row['gst_percent'] = $gstPercent;
        $row['line_total'] = $lineTotal;
        $services[] = $row;
        $subtotal += $lineTotal;
        $taxAmount += $lineTotal * ($gstPercent / 100);
    }

    $isCancelled = $cart['status'] === 'CANCELLED';
    if(count($services) === 0 && !$isCancelled){
        throw new Exception("This job cart has no services to invoice", 400);
    }

    // Membership is now a prepaid wallet, not a percentage discount.
    // Therefore the full GST-inclusive invoice total can be paid from the
    // customer's membership balance. Package and standalone services are both
    // eligible because the membership acts as a payment method.
    $subtotal = round($subtotal, 2);
    $taxAmount = round($taxAmount, 2);
    $grossTotal = $isCancelled ? 0.0 : round($subtotal + $taxAmount, 2);

    $custName = invEscape($conn, $cart['customer_name'] ?? 'Walk-in');
    $custPhone = invEscape($conn, $cart['customer_phone'] ?? '');

    $membershipUsed = 0.0;
    $membershipBalanceAfter = null;
    $membershipId = !empty($cart['membership_id']) ? (int)$cart['membership_id'] : 0;

    if(!$isCancelled && $membershipId > 0 && $grossTotal > 0){
        // Snapshot membership ID on the job cart means this exact membership
        // wallet is charged even if the customer's active membership changes later.
        $mRes = mysqli_query($conn, "SELECT * FROM customer_memberships WHERE id='$membershipId' AND customer_id='".(int)$cart['customer_id']."' AND salon_id='".(int)$cart['salon_id']."' LIMIT 1 FOR UPDATE");
        if($mRes && mysqli_num_rows($mRes) > 0){
            $membership = mysqli_fetch_assoc($mRes);
            $membershipBalance = max(0, (float)($membership['balance_amount'] ?? 0));
            // Backward-compatible fallback for memberships created before the
            // balance column existed.
            if($membership['balance_amount'] === null || $membership['balance_amount'] === ''){
                $membershipBalance = max(0, (float)$membership['amount'] - (float)($membership['used_amount'] ?? 0));
            }
            $membershipUsed = round(min($grossTotal, $membershipBalance), 2);
            $membershipBalanceAfter = round(max(0, $membershipBalance - $membershipUsed), 2);

            if($membershipUsed > 0){
                $usedSoFar = (float)($membership['used_amount'] ?? 0);
                $update = mysqli_query($conn, "UPDATE customer_memberships SET balance_amount='$membershipBalanceAfter', used_amount='".round($usedSoFar + $membershipUsed,2)."', last_used_at=NOW(), updated_at=NOW() WHERE id='$membershipId'");
                if(!$update) throw new Exception("Could not update membership balance", 500);
            }
        }
    }

    $paidAmount = $membershipUsed;
    $balanceAmount = round(max(0, $grossTotal - $membershipUsed), 2);
    $paymentStatus = $isCancelled ? 'CANCELLED' : ($balanceAmount <= 0.009 ? 'PAID' : 'UNPAID');

    // No membership discount is applied here. The original amount remains the
    // invoice total, while membership is shown separately as the payment source.
    $discountAmount = 0.0;

    $inserted = mysqli_query($conn, "
        INSERT INTO invoices
        (salon_id, job_cart_id, customer_name, customer_phone, subtotal_amount, discount_amount, tax_amount, total_amount, paid_amount, balance_amount, payment_status, membership_used_amount)
        VALUES
        ('{$cart['salon_id']}', '$jobCartId', '$custName', '$custPhone', '$subtotal', '$discountAmount', '$taxAmount', '$grossTotal', '$paidAmount', '$balanceAmount', '$paymentStatus', '$membershipUsed')
    ");
    if(!$inserted){
        throw new Exception(mysqli_error($conn), 500);
    }
    $invoiceId = mysqli_insert_id($conn);

    // Record an auditable membership debit linked to this exact invoice/job.
    if($membershipId > 0 && $membershipUsed > 0){
        $note = invEscape($conn, "Membership payment for job cart {$cart['job_cart_code']}");
        $before = round($membershipBalanceAfter + $membershipUsed, 2);
        $tx = mysqli_query($conn, "
            INSERT INTO membership_transactions
            (salon_id, customer_membership_id, customer_id, job_cart_id, invoice_id, transaction_type, amount, balance_before, balance_after, note)
            VALUES
            ('{$cart['salon_id']}', '$membershipId', '{$cart['customer_id']}', '$jobCartId', '$invoiceId', 'DEBIT', '$membershipUsed', '$before', '$membershipBalanceAfter', '$note')
        ");
        if(!$tx) throw new Exception(mysqli_error($conn), 500);
    }

    $insertedRow = mysqli_fetch_assoc(mysqli_query($conn, "SELECT invoice_date FROM invoices WHERE id='$invoiceId'"));
    $invoiceCode = invEscape($conn, invInvoiceCode($cart['salon_name'], $insertedRow['invoice_date']));
    mysqli_query($conn, "UPDATE invoices SET invoice_code='$invoiceCode' WHERE id='$invoiceId'");

    foreach($services as $service){
        $svcName = invEscape($conn, $service['service_name'] ?? 'Service');
        $price = (float)$service['price'];
        $qty = (int)$service['qty'];
        $gstPercent = (float)$service['gst_percent'];
        $lineTotal = (float)$service['line_total'];
        $serviceStaffId = !empty($service['staff_id']) ? (int)$service['staff_id'] : 0;
        $serviceCommissionPercent = $serviceStaffId ? (isset($service['commission_percent']) ? min(100,max(0,(float)$service['commission_percent'])) : commissionRate($conn,$serviceStaffId,(int)$cart['salon_id'])) : 0.0;
        if($serviceStaffId && $serviceCommissionPercent === null) $serviceStaffId = 0;
        $serviceCommissionAmount = $serviceStaffId ? round($lineTotal * $serviceCommissionPercent / 100, 2) : 0.0;
        $staffSql = $serviceStaffId ? (string)$serviceStaffId : 'NULL';
        $itemInserted = mysqli_query($conn, "
            INSERT INTO invoice_items (invoice_id, service_name, unit_price, quantity, line_total, gst_percent, staff_id, commission_percent, commission_amount)
            VALUES ('$invoiceId', '$svcName', '$price', '$qty', '$lineTotal', '$gstPercent', $staffSql, '$serviceCommissionPercent', '$serviceCommissionAmount')
        ");
        if(!$itemInserted){
            throw new Exception(mysqli_error($conn), 500);
        }
        $invoiceItemId = mysqli_insert_id($conn);
        if($serviceStaffId && $serviceCommissionAmount > 0){
            $commissionDate = date('Y-m-d', strtotime($insertedRow['invoice_date'] ?? date('Y-m-d')));
            $okCommission = mysqli_query($conn, "INSERT INTO staff_commissions (salon_id,staff_id,source_type,source_id,source_item_id,sale_date,base_amount,commission_percent,commission_amount,status,created_by) VALUES (".(int)$cart['salon_id'].",$serviceStaffId,'SERVICE',$invoiceId,$invoiceItemId,'$commissionDate','$lineTotal','$serviceCommissionPercent','$serviceCommissionAmount','PENDING',".(int)($decodedToken['data']['user_id']??0).") ON DUPLICATE KEY UPDATE commission_percent=VALUES(commission_percent),commission_amount=VALUES(commission_amount),base_amount=VALUES(base_amount)");
            if(!$okCommission) throw new Exception(mysqli_error($conn),500);
        }
    }

    mysqli_commit($conn);

    $invoice = mysqli_fetch_assoc(mysqli_query($conn, "SELECT * FROM invoices WHERE id='$invoiceId'"));
    $invoice['salon_name'] = $cart['salon_name'];
    $invoice['real_id'] = (int)$invoice['id'];
    $invoice['membership_used_amount'] = (float)$membershipUsed;
    $invoice['membership_balance_after'] = $membershipBalanceAfter;
    $invoice['membership_payment_note'] = $membershipUsed > 0
        ? '₹'.number_format($membershipUsed,2).' deducted from customer membership balance.'
        : null;
    $itemsResult = mysqli_query($conn, "SELECT * FROM invoice_items WHERE invoice_id='{$invoice['id']}'");
    $items = [];
    while($row = mysqli_fetch_assoc($itemsResult)) $items[] = $row;
    $invoice['items'] = $items;

    echo json_encode(["status" => true, "data" => $invoice]);
} catch (Throwable $e) {
    mysqli_rollback($conn);
    $code = (int)$e->getCode();
    if($code < 400 || $code > 599) $code = 500;
    invResponse($code, ["status" => false, "message" => $e->getMessage()]);
}

?>
