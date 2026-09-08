<?php
/**
 * Live/header + historical CRM notifications.
 *
 * Supported query params:
 *   - limit: 1..50 (default 30 for the header)
 *   - page: 1..N (default 1)
 *
 * The endpoint combines job-created, low-stock and appointment-booked
 * activity into one chronological feed.
 */
header("Content-Type: application/json; charset=utf-8");
header("Cache-Control: no-store, no-cache, must-revalidate, max-age=0");
header("Pragma: no-cache");
header("Expires: 0");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);
$branchId = invBranchId($decodedToken, $conn, $salonId, $_GET['branch_id'] ?? null);

if($salonId !== null){
    invSyncStockAlerts($conn, $salonId);
}

$page = max(1, (int)($_GET['page'] ?? 1));
$limit = (int)($_GET['limit'] ?? 30);
$limit = max(1, min(50, $limit));
$offset = ($page - 1) * $limit;

// Fetch enough rows from each source to produce a correct global page after
// merging the three activity streams chronologically.
$fetchCount = min(1000, $offset + $limit);

$jobWhere = "1=1";
$stockWhere = "1=1";
$apptWhere = "1=1";

if($salonId !== null){
    $sid = (int)$salonId;
    $jobWhere .= " AND jc.salon_id='$sid'";
    $stockWhere .= " AND sa.salon_id='$sid'";
    $apptWhere .= " AND a.salon_id='$sid'";
}
if($branchId !== null){
    $bid = (int)$branchId;
    $jobWhere .= " AND jc.branch_id='$bid'";
    $stockWhere .= " AND sa.branch_id='$bid'";
    $apptWhere .= " AND a.branch_id='$bid'";
}

function notifRows($conn, $sql){
    $result = mysqli_query($conn, $sql);
    if(!$result) return [];
    $rows = [];
    while($row = mysqli_fetch_assoc($result)) $rows[] = $row;
    return $rows;
}

function notifCount($conn, $sql){
    $result = mysqli_query($conn, $sql);
    if(!$result) return 0;
    $row = mysqli_fetch_assoc($result);
    return (int)($row['total'] ?? 0);
}

$jobs = notifRows($conn, "
    SELECT jc.id, jc.customer_id, jc.created_at AS event_time, jc.start_time,
           COALESCE(c.name, 'Unknown customer') AS customer_name,
           jc.job_cart_code
    FROM job_carts jc
    LEFT JOIN customers c ON c.id = jc.customer_id
    WHERE $jobWhere
    ORDER BY jc.created_at DESC, jc.id DESC
    LIMIT $fetchCount
");

// Low-stock notifications are derived from the live products table, not only stock_alerts.
// This guarantees a notification even when a product became low before an alert
// row was created, when stock was edited directly, or when the alert was resolved.
$stock = notifRows($conn, "
    SELECT
           COALESCE(sa.id, p.id) AS id,
           COALESCE(sa.created_at, p.updated_at, NOW()) AS event_time,
           p.current_stock,
           p.low_stock_alert AS threshold,
           COALESCE(p.name, 'Unknown product') AS product_name,
           COALESCE(b.name, '') AS branch_name
    FROM products p
    LEFT JOIN stock_alerts sa
      ON sa.product_id = p.id
     AND sa.status='OPEN'
    LEFT JOIN branches b ON b.id = p.branch_id
    WHERE p.status='1'
      AND p.low_stock_alert > 0
      AND p.current_stock <= p.low_stock_alert
      AND (sa.id IS NULL OR sa.status='OPEN')
      " . ($salonId !== null ? " AND p.salon_id='" . (int)$salonId . "'" : "") . "
      " . ($branchId !== null ? " AND (p.branch_id='" . (int)$branchId . "' OR p.branch_id IS NULL)" : "") . "
    ORDER BY event_time DESC, p.id DESC
    LIMIT $fetchCount
");

$appointments = notifRows($conn, "
    SELECT a.id, a.customer_id, a.created_at AS event_time, a.start_time AS appointment_time,
           a.status, COALESCE(c.name, 'Unknown customer') AS customer_name,
           COALESCE(a.service_name, '') AS service_name
    FROM appointments a
    LEFT JOIN customers c ON c.id = a.customer_id
    WHERE $apptWhere AND a.status NOT IN ('CANCELLED')
    ORDER BY a.created_at DESC, a.id DESC
    LIMIT $fetchCount
");

$items = [];

foreach($jobs as $row){
    $items[] = [
        "id" => "job_" . (int)$row["id"],
        "type" => "job",
        "title" => "Job created",
        "message" => $row["customer_name"],
        "customer_id" => (int)($row["customer_id"] ?? 0),
        "detail" => !empty($row["job_cart_code"]) ? "Job " . $row["job_cart_code"] : "New job cart",
        "event_time" => $row["event_time"],
        "display_time" => $row["event_time"],
        "sort_time" => strtotime($row["event_time"] ?? '') ?: 0
    ];
}

foreach($stock as $row){
    $items[] = [
        "id" => "stock_" . (int)$row["id"],
        "type" => "stock",
        "title" => "Low stock",
        "message" => $row["product_name"],
        "detail" => "Stock: " . $row["current_stock"] . " / Alert at: " . $row["threshold"],
        "event_time" => $row["event_time"],
        "display_time" => $row["event_time"],
        "sort_time" => strtotime($row["event_time"] ?? '') ?: 0
    ];
}

foreach($appointments as $row){
    $items[] = [
        "id" => "appointment_" . (int)$row["id"],
        "type" => "appointment",
        "title" => "Appointment booked",
        "message" => $row["customer_name"],
        "customer_id" => (int)($row["customer_id"] ?? 0),
        "detail" => !empty($row["service_name"]) ? $row["service_name"] : "Appointment",
        "event_time" => $row["event_time"],
        "display_time" => $row["appointment_time"],
        "sort_time" => strtotime($row["event_time"] ?? '') ?: 0
    ];
}

usort($items, function($a, $b){
    $cmp = ($b["sort_time"] ?? 0) <=> ($a["sort_time"] ?? 0);
    if($cmp !== 0) return $cmp;
    return strcmp((string)$b["id"], (string)$a["id"]);
});

$total =
    notifCount($conn, "SELECT COUNT(*) AS total FROM job_carts jc WHERE $jobWhere") +
    notifCount($conn, "SELECT COUNT(*) AS total FROM products p WHERE p.status='1' AND p.low_stock_alert > 0 AND p.current_stock <= p.low_stock_alert" . ($salonId !== null ? " AND p.salon_id='" . (int)$salonId . "'" : "") . ($branchId !== null ? " AND (p.branch_id='" . (int)$branchId . "' OR p.branch_id IS NULL)" : "")) +
    notifCount($conn, "SELECT COUNT(*) AS total FROM appointments a WHERE $apptWhere AND a.status NOT IN ('CANCELLED')");

$items = array_slice($items, $offset, $limit);
foreach($items as &$item) unset($item['sort_time']);
unset($item);

$totalPages = $total > 0 ? (int)ceil($total / $limit) : 1;

// Header consumers can continue using data.notifications exactly as before.
// All Notifications uses the pagination metadata to render 50 rows per page.
echo json_encode([
    "status" => true,
    "data" => [
        "notifications" => $items,
        "count" => count($items),
        "total" => $total,
        "page" => $page,
        "limit" => $limit,
        "total_pages" => $totalPages,
        "has_previous" => $page > 1,
        "has_next" => $page < $totalPages
    ]
]);
?>
