<?php

header("Content-Type: application/json");

require_once("../config/database.php");
require_once("../middleware/verify_token.php");
require_once("../middleware/authorize.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin"]);

$input = json_decode(file_get_contents("php://input"), true);
$branchId = (int)($input['branch_id'] ?? 0);

if($branchId <= 0){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "Valid branch_id is required"]);
    exit;
}

$role = $decodedToken['data']['role'] ?? '';
$tokenSalonId = !empty($decodedToken['data']['salon_id']) ? (int)$decodedToken['data']['salon_id'] : 0;

// Normal users/admins are locked to their token salon. Super admins are
// global and the selected branch itself determines the salon scope.
if($role === 'super_admin'){
    $branchStmt = mysqli_prepare($conn, "SELECT id, name, salon_id, status FROM branches WHERE id = ? LIMIT 1");
}else{
    if($tokenSalonId <= 0){
        http_response_code(400);
        echo json_encode(["status" => false, "message" => "No salon selected for this account"]);
        exit;
    }
    $salonId = $tokenSalonId;
    $branchStmt = mysqli_prepare($conn, "SELECT id, name, salon_id, status FROM branches WHERE id = ? AND salon_id = ? LIMIT 1");
}
if(!$branchStmt){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "Database error while checking branch"]);
    exit;
}
if($role === 'super_admin'){
    mysqli_stmt_bind_param($branchStmt, "i", $branchId);
}else{
    mysqli_stmt_bind_param($branchStmt, "ii", $branchId, $salonId);
}
mysqli_stmt_execute($branchStmt);
$branchResult = mysqli_stmt_get_result($branchStmt);
$branch = $branchResult ? mysqli_fetch_assoc($branchResult) : null;
mysqli_stmt_close($branchStmt);

if(!$branch){
    http_response_code(404);
    echo json_encode(["status" => false, "message" => "Branch not found for this salon"]);
    exit;
}

if($role === 'super_admin'){
    $salonId = (int)$branch['salon_id'];
    if($salonId <= 0){
        http_response_code(500);
        echo json_encode(["status" => false, "message" => "Branch has no valid salon"]);
        exit;
    }
}

function dbTableExists($conn, $table){
    $tableEsc = mysqli_real_escape_string($conn, $table);
    $result = mysqli_query($conn, "SHOW TABLES LIKE '$tableEsc'");
    return $result && mysqli_num_rows($result) > 0;
}

function dbColumnExists($conn, $table, $column){
    if(!dbTableExists($conn, $table)) return false;
    $tableEsc = mysqli_real_escape_string($conn, $table);
    $columnEsc = mysqli_real_escape_string($conn, $column);
    $result = mysqli_query($conn, "SHOW COLUMNS FROM `$tableEsc` LIKE '$columnEsc'");
    return $result && mysqli_num_rows($result) > 0;
}

function fetchIdList($conn, $sql, $key = 'id'){
    $ids = [];
    $result = mysqli_query($conn, $sql);
    if(!$result) throw new Exception(mysqli_error($conn));
    while($row = mysqli_fetch_assoc($result)){
        $id = (int)($row[$key] ?? 0);
        if($id > 0) $ids[$id] = $id;
    }
    return array_values($ids);
}

function intList($ids){
    $ids = array_values(array_filter(array_map('intval', $ids), function($v){ return $v > 0; }));
    return $ids ? implode(',', array_unique($ids)) : '0';
}

function deleteWhereIn($conn, $table, $column, $ids){
    if(!$ids || !dbColumnExists($conn, $table, $column)) return 0;
    $tableEsc = preg_replace('/[^A-Za-z0-9_]/', '', $table);
    $columnEsc = preg_replace('/[^A-Za-z0-9_]/', '', $column);
    $sql = "DELETE FROM `$tableEsc` WHERE `$columnEsc` IN (" . intList($ids) . ")";
    if(!mysqli_query($conn, $sql)) throw new Exception("Could not delete data from $table: " . mysqli_error($conn));
    return mysqli_affected_rows($conn);
}

function deleteDirectBranchRows($conn, $table, $branchId){
    if(!dbColumnExists($conn, $table, 'branch_id')) return 0;
    $tableEsc = preg_replace('/[^A-Za-z0-9_]/', '', $table);
    if(!mysqli_query($conn, "DELETE FROM `$tableEsc` WHERE branch_id=" . (int)$branchId)){
        throw new Exception("Could not delete branch data from $table: " . mysqli_error($conn));
    }
    return mysqli_affected_rows($conn);
}

mysqli_begin_transaction($conn);

try{
    // Collect parent IDs before deleting any branch-owned rows.
    $jobCartIds = dbTableExists($conn, 'job_carts') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM job_carts WHERE branch_id=" . (int)$branchId)
        : [];
    $appointmentIds = dbTableExists($conn, 'appointments') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM appointments WHERE branch_id=" . (int)$branchId)
        : [];
    $purchaseIds = dbTableExists($conn, 'product_purchases') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM product_purchases WHERE branch_id=" . (int)$branchId)
        : [];
    $saleIds = dbTableExists($conn, 'retail_sales') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM retail_sales WHERE branch_id=" . (int)$branchId)
        : [];
    $customerIds = dbTableExists($conn, 'customers') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM customers WHERE branch_id=" . (int)$branchId)
        : [];
    $ticketIds = dbTableExists($conn, 'support_tickets') && dbColumnExists($conn, 'branch_id')
        ? fetchIdList($conn, "SELECT id FROM support_tickets WHERE branch_id=" . (int)$branchId)
        : [];

    // Invoices do not store branch_id in this project. They are generated from
    // branch-owned job carts / appointments, so collect their IDs before the
    // parent rows are removed.
    $invoiceIds = [];
    if(dbTableExists($conn, 'invoices')){
        if($jobCartIds && dbColumnExists($conn, 'job_cart_id')){
            $invoiceIds = array_merge($invoiceIds, fetchIdList($conn, "SELECT id FROM invoices WHERE job_cart_id IN (" . intList($jobCartIds) . ")"));
        }
        if($appointmentIds && dbColumnExists($conn, 'appointment_id')){
            $invoiceIds = array_merge($invoiceIds, fetchIdList($conn, "SELECT id FROM invoices WHERE appointment_id IN (" . intList($appointmentIds) . ")"));
        }
        $invoiceIds = array_values(array_unique(array_map('intval', $invoiceIds)));
    }

    // Child/detail rows first.
    deleteWhereIn($conn, 'job_cart_services', 'job_cart_id', $jobCartIds);
    deleteWhereIn($conn, 'product_purchase_items', 'purchase_id', $purchaseIds);
    deleteWhereIn($conn, 'retail_sale_items', 'sale_id', $saleIds);
    deleteWhereIn($conn, 'invoice_items', 'invoice_id', $invoiceIds);
    deleteWhereIn($conn, 'payments', 'invoice_id', $invoiceIds);

    // Commission rows are linked by source type/id rather than branch_id.
    if($invoiceIds && dbTableExists($conn, 'staff_commissions')){
        $invoiceList = intList($invoiceIds);
        if(dbColumnExists($conn, 'source_type') && dbColumnExists($conn, 'source_id')){
            if(!mysqli_query($conn, "DELETE FROM staff_commissions WHERE source_type='SERVICE' AND source_id IN ($invoiceList)")){
                throw new Exception("Could not delete service commission data: " . mysqli_error($conn));
            }
        }
    }
    if($saleIds && dbTableExists($conn, 'staff_commissions')){
        $saleList = intList($saleIds);
        if(dbColumnExists($conn, 'source_type') && dbColumnExists($conn, 'source_id')){
            if(!mysqli_query($conn, "DELETE FROM staff_commissions WHERE source_type='PRODUCT' AND source_id IN ($saleList)")){
                throw new Exception("Could not delete product commission data: " . mysqli_error($conn));
            }
        }
    }

    // Membership wallet transactions may be tied to an invoice/job cart and
    // can also belong to branch-owned customers. Delete the transaction rows
    // before customer memberships/packages.
    if(dbTableExists($conn, 'membership_transactions')){
        $clauses = [];
        if($invoiceIds && dbColumnExists($conn, 'invoice_id')) $clauses[] = 'invoice_id IN (' . intList($invoiceIds) . ')';
        if($jobCartIds && dbColumnExists($conn, 'job_cart_id')) $clauses[] = 'job_cart_id IN (' . intList($jobCartIds) . ')';
        if($customerIds && dbColumnExists($conn, 'customer_id')) $clauses[] = 'customer_id IN (' . intList($customerIds) . ')';
        if($clauses){
            if(!mysqli_query($conn, 'DELETE FROM membership_transactions WHERE ' . implode(' OR ', $clauses))){
                throw new Exception("Could not delete membership transaction data: " . mysqli_error($conn));
            }
        }
    }

    // Customer-owned package and membership records are branch-related when
    // their customer belongs to this branch. Remove their detail rows first.
    $packageIds = [];
    if($customerIds && dbTableExists($conn, 'customer_packages') && dbColumnExists($conn, 'customer_id')){
        $packageIds = fetchIdList($conn, "SELECT id FROM customer_packages WHERE customer_id IN (" . intList($customerIds) . ")");
    }
    deleteWhereIn($conn, 'customer_package_services', 'customer_package_id', $packageIds);
    deleteWhereIn($conn, 'customer_packages', 'id', $packageIds);
    deleteWhereIn($conn, 'customer_memberships', 'customer_id', $customerIds);

    // Support ticket messages are children of branch-owned tickets.
    deleteWhereIn($conn, 'support_ticket_messages', 'ticket_id', $ticketIds);

    // Remove invoices before their source appointment/job-cart rows. This is
    // important on installations that have foreign keys enabled.
    deleteWhereIn($conn, 'invoices', 'id', $invoiceIds);

    // Delete all direct branch-scoped data. Do not delete salon-wide master
    // data such as services, staff, vendors, brands or salon settings.
    $directTables = [
        'stock_movements',
        'stock_alerts',
        'reorder_suggestions',
        'vendor_payments',
        'expenses',
        'product_purchases',
        'retail_sales',
        'appointments',
        'job_carts',
        'products',
        'support_tickets',
        'customers'
    ];
    foreach($directTables as $table){
        deleteDirectBranchRows($conn, $table, $branchId);
    }

    // The branch itself is deleted only after every branch-owned row has been
    // removed. The salon_id guard prevents cross-salon deletion.
    $deleteStmt = mysqli_prepare($conn, "DELETE FROM branches WHERE id = ? AND salon_id = ?");
    if(!$deleteStmt) throw new Exception("Could not prepare branch deletion");
    mysqli_stmt_bind_param($deleteStmt, "ii", $branchId, $salonId);
    if(!mysqli_stmt_execute($deleteStmt)){
        $err = mysqli_stmt_error($deleteStmt);
        mysqli_stmt_close($deleteStmt);
        throw new Exception($err ?: "Could not delete branch");
    }
    $deletedBranch = mysqli_stmt_affected_rows($deleteStmt);
    mysqli_stmt_close($deleteStmt);

    if($deletedBranch !== 1) throw new Exception("Branch could not be deleted");

    mysqli_commit($conn);

    echo json_encode([
        "status" => true,
        "message" => "Branch deleted successfully",
        "data" => [
            "id" => $branchId,
            "name" => $branch['name'],
            "salon_id" => $salonId
        ]
    ]);
}catch(Throwable $e){
    mysqli_rollback($conn);
    http_response_code(500);
    echo json_encode([
        "status" => false,
        "message" => $e->getMessage() ?: "Could not delete branch. No changes were saved."
    ]);
}

?>
