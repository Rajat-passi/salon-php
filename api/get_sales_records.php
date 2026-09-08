<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);

$search = trim((string)($_GET['search'] ?? ''));
$startDate = trim((string)($_GET['start_date'] ?? ''));
$endDate = trim((string)($_GET['end_date'] ?? ''));
$payment = trim((string)($_GET['payment'] ?? ''));
$type = strtolower(trim((string)($_GET['type'] ?? 'all')));

function srEsc($conn, $value){
    return mysqli_real_escape_string($conn, (string)$value);
}
function srDateValid($value){
    return $value !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value);
}

$records = [];

/* ---------------- SERVICE / JOB-CART / APPOINTMENT INVOICES ---------------- */
$invoiceSql = "SELECT inv.*,
    COALESCE(jc.branch_id, ap.branch_id) AS record_branch_id,
    COALESCE(jc.staff_id, ap.staff_id) AS record_staff_id,
    COALESCE(uj.username, ua.username) AS created_by_name,
    st.staff_name AS sales_by_name,
    pm.payment_methods,
    pm.payment_received
    FROM invoices inv
    LEFT JOIN job_carts jc ON jc.id = inv.job_cart_id
    LEFT JOIN appointments ap ON ap.id = inv.appointment_id
    LEFT JOIN users uj ON uj.id = jc.created_by
    LEFT JOIN users ua ON ua.id = ap.created_by
    LEFT JOIN staff st ON st.id = COALESCE(jc.staff_id, ap.staff_id)
    LEFT JOIN (
        SELECT invoice_id,
               GROUP_CONCAT(DISTINCT method ORDER BY method SEPARATOR ', ') AS payment_methods,
               SUM(amount) AS payment_received
        FROM payments
        GROUP BY invoice_id
    ) pm ON pm.invoice_id = inv.id
    WHERE 1=1";

if($salonId !== null) $invoiceSql .= " AND inv.salon_id='" . srEsc($conn, $salonId) . "'";
if($branchId !== null) $invoiceSql .= " AND COALESCE(jc.branch_id, ap.branch_id)='" . srEsc($conn, $branchId) . "'";
if(srDateValid($startDate)) $invoiceSql .= " AND DATE(inv.invoice_date) >= '" . srEsc($conn, $startDate) . "'";
if(srDateValid($endDate)) $invoiceSql .= " AND DATE(inv.invoice_date) <= '" . srEsc($conn, $endDate) . "'";
if($search !== ''){
    $q = srEsc($conn, $search);
    $invoiceSql .= " AND (inv.customer_name LIKE '%$q%' OR inv.customer_phone LIKE '%$q%' OR inv.invoice_code LIKE '%$q%' OR inv.id LIKE '%$q%')";
}

$invoiceResult = mysqli_query($conn, $invoiceSql);
if(!$invoiceResult){
    invResponse(500, ["status" => false, "message" => mysqli_error($conn)]);
}

while($row = mysqli_fetch_assoc($invoiceResult)){
    $membershipUsed = (float)($row['membership_used_amount'] ?? 0);
    $paymentMethods = trim((string)($row['payment_methods'] ?? ''));
    if($membershipUsed > 0){
        $paymentMethods = $paymentMethods !== '' ? 'Membership + ' . $paymentMethods : 'Membership';
    }
    if($paymentMethods === ''){
        $paymentMethods = ((float)($row['paid_amount'] ?? 0) > 0) ? 'Recorded payment' : 'Unpaid';
    }

    if($payment !== '' && stripos($paymentMethods, $payment) === false) continue;

    $records[] = [
        'id' => (int)$row['id'],
        'real_id' => (int)$row['id'],
        'type' => 'invoice',
        'record_type' => 'Service Sale',
        'customer_id' => null,
        'name' => $row['customer_name'] ?: 'Walk-in',
        'phone' => $row['customer_phone'] ?: '—',
        'date' => $row['invoice_date'],
        'sales_cost' => (float)$row['subtotal_amount'],
        'total_sales' => (float)$row['total_amount'],
        'payment_mode' => $paymentMethods,
        'sales_by' => $row['sales_by_name'] ?: ($row['created_by_name'] ?: '—'),
        'invoice_number' => $row['invoice_code'] ?: ('INV-' . (int)$row['id']),
        'created_by' => $row['created_by_name'] ?: '—',
        'status' => $row['payment_status'] ?: 'UNPAID',
        'membership_used' => $membershipUsed,
        'balance_due' => (float)$row['balance_amount'],
        'branch_id' => $row['record_branch_id'] !== null ? (int)$row['record_branch_id'] : null,
        'action_url' => 'html/crm/view-invoice.html?id=' . (int)$row['id']
    ];
}

/* ---------------- RETAIL SALES ---------------- */
$retailSql = "SELECT rs.*, c.name AS customer_name, c.phone AS customer_phone,
    u.username AS created_by_name,
    b.name AS branch_name
    FROM retail_sales rs
    LEFT JOIN customers c ON c.id = rs.customer_id
    LEFT JOIN users u ON u.id = rs.created_by_id
    LEFT JOIN branches b ON b.id = rs.branch_id
    WHERE 1=1";

if($salonId !== null) $retailSql .= " AND rs.salon_id='" . srEsc($conn, $salonId) . "'";
if($branchId !== null) $retailSql .= " AND rs.branch_id='" . srEsc($conn, $branchId) . "'";
if(srDateValid($startDate)) $retailSql .= " AND DATE(rs.sale_date) >= '" . srEsc($conn, $startDate) . "'";
if(srDateValid($endDate)) $retailSql .= " AND DATE(rs.sale_date) <= '" . srEsc($conn, $endDate) . "'";
if($search !== ''){
    $q = srEsc($conn, $search);
    $retailSql .= " AND (c.name LIKE '%$q%' OR c.phone LIKE '%$q%' OR rs.sale_code LIKE '%$q%' OR rs.id LIKE '%$q%')";
}

$retailResult = mysqli_query($conn, $retailSql);
if(!$retailResult){
    // Retail sales are an optional module. Do not break the whole Sales Records
    // page if an older database has not installed the retail_sales table yet.
    $retailResult = false;
}

if($retailResult){
    while($row = mysqli_fetch_assoc($retailResult)){
        $paymentMode = $row['payment_method'] ?: 'Unpaid';
        if($payment !== '' && stripos($paymentMode, $payment) === false) continue;

        $records[] = [
            'id' => (int)$row['id'],
            'real_id' => (int)$row['id'],
            'type' => 'retail',
            'record_type' => 'Retail Sale',
            'customer_id' => !empty($row['customer_id']) ? (int)$row['customer_id'] : null,
            'name' => $row['customer_name'] ?: 'Walk-in',
            'phone' => $row['customer_phone'] ?: '—',
            'date' => $row['sale_date'],
            'sales_cost' => (float)$row['subtotal_amount'],
            'total_sales' => (float)$row['total_amount'],
            'payment_mode' => $paymentMode,
            'sales_by' => $row['created_by_name'] ?: '—',
            'invoice_number' => $row['sale_code'] ?: ('RET-' . (int)$row['id']),
            'created_by' => $row['created_by_name'] ?: '—',
            'status' => 'PAID',
            'membership_used' => 0,
            'balance_due' => 0,
            'branch_id' => $row['branch_id'] !== null ? (int)$row['branch_id'] : null,
            'action_url' => 'html/crm/product-retail.html?sale_id=' . (int)$row['id']
        ];
    }
}

usort($records, function($a, $b){
    $ad = strtotime($a['date'] ?? '') ?: 0;
    $bd = strtotime($b['date'] ?? '') ?: 0;
    if($ad === $bd) return ($b['id'] <=> $a['id']);
    return $bd <=> $ad;
});

foreach($records as &$record){
    $record['date_display'] = !empty($record['date']) ? date('d M Y, h:i A', strtotime($record['date'])) : '—';
}
unset($record);

echo json_encode([
    'status' => true,
    'data' => $records,
    'count' => count($records)
]);

?>
