<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$appointmentId = (int)($_GET['appointment_id'] ?? 0);

if($appointmentId <= 0){
    invResponse(400, ["status" => false, "message" => "Valid appointment ID is required"]);
}

// 1) Does an invoice already exist for this appointment? If so, return it.
$existing = mysqli_query($conn, "SELECT * FROM invoices WHERE appointment_id='$appointmentId' LIMIT 1");
$invoice = $existing ? mysqli_fetch_assoc($existing) : null;

if(!$invoice){
    $apptSql = "SELECT a.*, c.name AS customer_name, c.phone AS customer_phone, sa.salon_name AS salon_name
                FROM appointments a
                LEFT JOIN customers c ON c.id = a.customer_id
                LEFT JOIN salons sa ON sa.id = a.salon_id
                WHERE a.id='$appointmentId'";
    if($salonId !== null){
        $apptSql .= " AND a.salon_id='$salonId'";
    }
    $apptResult = mysqli_query($conn, $apptSql);
    if(!$apptResult || mysqli_num_rows($apptResult) === 0){
        invResponse(404, ["status" => false, "message" => "Appointment not found"]);
    }
    $appt = mysqli_fetch_assoc($apptResult);

    if($appt['status'] !== 'COMPLETED' && $appt['status'] !== 'CANCELLED' && $appt['status'] !== 'NO_SHOW'){
        invResponse(409, ["status" => false, "message" => "Invoice is only available once the appointment is completed, cancelled or marked no-show"]);
    }

    $isVoid = in_array($appt['status'], ['CANCELLED', 'NO_SHOW'], true);
    $subtotal = (float)$appt['estimated_amount'];

    if($subtotal <= 0 && !$isVoid){
        invResponse(400, ["status" => false, "message" => "This appointment has no service amount to invoice"]);
    }

    $custName = invEscape($conn, $appt['customer_name'] ?? 'Walk-in');
    $custPhone = invEscape($conn, $appt['customer_phone'] ?? '');
    $total = $subtotal;
    $paymentStatus = $isVoid ? 'CANCELLED' : 'UNPAID';
    $paidAmount = 0;
    $balanceAmount = $isVoid ? 0 : $total;

    mysqli_query($conn, "
        INSERT INTO invoices
        (salon_id, appointment_id, customer_name, customer_phone, subtotal_amount, discount_amount, tax_amount, total_amount, paid_amount, balance_amount, payment_status)
        VALUES
        ('{$appt['salon_id']}', '$appointmentId', '$custName', '$custPhone', '$subtotal', 0, 0, '$total', '$paidAmount', '$balanceAmount', '$paymentStatus')
    ");
    $invoiceId = mysqli_insert_id($conn);

    $insertedRow = mysqli_fetch_assoc(mysqli_query($conn, "SELECT invoice_date FROM invoices WHERE id='$invoiceId'"));
    $invoiceCode = invEscape($conn, invInvoiceCode($appt['salon_name'], $insertedRow['invoice_date']));
    mysqli_query($conn, "UPDATE invoices SET invoice_code='$invoiceCode' WHERE id='$invoiceId'");

    if(!empty($appt['service_name']) && $subtotal > 0){
        $svcName = invEscape($conn, $appt['service_name']);
        mysqli_query($conn, "
            INSERT INTO invoice_items (invoice_id, service_name, unit_price, quantity, line_total)
            VALUES ('$invoiceId', '$svcName', '$subtotal', 1, '$subtotal')
        ");
    }

    $invoice = mysqli_fetch_assoc(mysqli_query($conn, "SELECT * FROM invoices WHERE id='$invoiceId'"));
    $invoice['salon_name'] = $appt['salon_name'];
} else {
    $salonRow = mysqli_fetch_assoc(mysqli_query($conn, "SELECT salon_name FROM salons WHERE id='{$invoice['salon_id']}'"));
    $invoice['salon_name'] = $salonRow['salon_name'] ?? '';
}

$invoice['real_id'] = (int)$invoice['id'];
if(empty($invoice['invoice_code'])){
    $invoice['invoice_code'] = invInvoiceCode($invoice['salon_name'], $invoice['invoice_date']);
}

$itemsResult = mysqli_query($conn, "SELECT * FROM invoice_items WHERE invoice_id='{$invoice['id']}'");
$items = [];
while($row = mysqli_fetch_assoc($itemsResult)){
    $items[] = $row;
}
$invoice['items'] = $items;

echo json_encode(["status" => true, "data" => $invoice]);

?>
