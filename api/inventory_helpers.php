<?php

/*
|--------------------------------------------------------------------------
| Inventory Helpers (Branches, Vendors, Products, Product Purchases)
|--------------------------------------------------------------------------
*/

function invResponse($statusCode, $payload){
    http_response_code($statusCode);
    echo json_encode($payload);
    exit;
}

function invReadJson(){
    $data = json_decode(file_get_contents("php://input"), true);

    if(!is_array($data)){
        invResponse(400, [
            "status" => false,
            "message" => "Invalid request payload"
        ]);
    }

    return $data;
}

function invEscape($conn, $value){
    return mysqli_real_escape_string($conn, trim((string)$value));
}

function invCode($prefix, $id){
    return $prefix . str_pad((int)$id, 4, "0", STR_PAD_LEFT);
}

// Validates the shared "customer" fields (name / phone / email) used by
// add_customer.php, update_customer.php, and anywhere else a customer is
// created (job carts, packages). Sends a 400 response and stops if invalid.
function invValidateCustomerFields($name, $phone, $email){
    $name = trim((string)$name);
    $phone = trim((string)$phone);
    $email = trim((string)$email);

    if($name === ''){
        invResponse(400, ["status" => false, "message" => "Customer name is required"]);
    }
    if(!preg_match('/^[A-Za-z ]+$/', $name)){
        invResponse(400, ["status" => false, "message" => "Customer name can only contain English letters and spaces"]);
    }

    if($phone === ''){
        invResponse(400, ["status" => false, "message" => "Phone number is required"]);
    }
    if(!preg_match('/^[0-9]{10}$/', $phone)){
        invResponse(400, ["status" => false, "message" => "Phone number must be exactly 10 digits"]);
    }

    if($email !== '' && !filter_var($email, FILTER_VALIDATE_EMAIL)){
        invResponse(400, ["status" => false, "message" => "Enter a valid email address"]);
    }
}

function invRequestId($data, $keys = ["real_id", "id"]){
    $value = null;

    foreach($keys as $key){
        if(!empty($data[$key])){
            $value = $data[$key];
            break;
        }
    }

    $id = intval($value);

    if($id <= 0){
        invResponse(400, [
            "status" => false,
            "message" => "Valid ID is required"
        ]);
    }

    return $id;
}

// Returns true when a Super Admin explicitly entered a branch from branch_select.html.
// In this mode the JWT's salon_id + branch_id are the authoritative working scope.
function invIsBranchScopedSuperAdmin($decodedToken){
    return ($decodedToken['data']['role'] ?? '') === 'super_admin'
        && ($decodedToken['data']['branch_scope'] ?? '') === 'branch'
        && !empty($decodedToken['data']['branch_id'])
        && !empty($decodedToken['data']['salon_id']);
}

// Resolves the effective salon scope for the current request.
// Global super_admin: optional requested salon_id, otherwise all salons.
// Branch-scoped super_admin: locked to the salon in the verified JWT.
// Everyone else: always their own token salon_id.
function invSalonId($decodedToken, $requestedSalonId = null){
    $role = $decodedToken['data']['role'] ?? '';

    if($role === "super_admin"){
        if(invIsBranchScopedSuperAdmin($decodedToken)){
            return intval($decodedToken['data']['salon_id']);
        }
        return $requestedSalonId ? intval($requestedSalonId) : null;
    }

    return intval($decodedToken['data']['salon_id'] ?? 0);
}

function invRequireSalonId($salonId){
    if(empty($salonId)){
        invResponse(400, [
            "status" => false,
            "message" => "Salon ID is required"
        ]);
    }
}


/**
 * Product GST schema guard.
 * Older installations may not have gst_percent on products yet.
 * Create it automatically so new products can consistently store the
 * fixed 18% GST rate without requiring a separate manual DB migration.
 */
function invEnsureProductGstColumn($conn){
    static $checked = false;
    static $ready = false;
    if($checked) return $ready;
    $checked = true;

    $check = mysqli_query($conn, "SHOW COLUMNS FROM products LIKE 'gst_percent'");
    if($check && mysqli_num_rows($check) > 0){
        $ready = true;
        return true;
    }

    $alter = mysqli_query(
        $conn,
        "ALTER TABLE products ADD COLUMN gst_percent DECIMAL(5,2) NOT NULL DEFAULT 18.00 AFTER selling_price"
    );
    $ready = (bool)$alter;
    return $ready;
}

// Confirms $branchId is an active branch belonging to $salonId (or, when
// $salonId is null - the super_admin "all salons" case - just that it's an
// active branch at all). This is the ONLY place branch ownership should be
// checked; every branch-scoped endpoint should route through it.
function invValidateBranchOwnership($conn, $branchId, $salonId){
    $branchId = (int)$branchId;
    if(!$branchId) return false;

    $sql = "SELECT id FROM branches WHERE id='$branchId' AND (status='active' OR status='1' OR status=1)";
    if($salonId !== null){
        $sql .= " AND salon_id='" . (int)$salonId . "'";
    }

    $result = mysqli_query($conn, $sql);
    return $result && mysqli_num_rows($result) > 0;
}

// Central "which branch does this request operate on" resolver.
//
// SECURITY: for every role except super_admin, the branch is whatever was
// locked into their JWT at branch-select time (see api/select_branch.php)
// - a client-supplied branch_id is NEVER trusted for authorization here,
// only the verified token's own claim is used. A super_admin may pass an
// explicit branch_id (e.g. for cross-branch admin views), but it is still
// validated against invValidateBranchOwnership() before being trusted; an
// invalid/foreign branch_id is silently treated as "no branch" (null)
// rather than granting access, so callers must invRequireBranchId() if a
// branch is mandatory for that endpoint.
function invBranchId($decodedToken, $conn, $salonId, $requestedBranchId = null){
    $role = $decodedToken['data']['role'] ?? '';

    if($role === "super_admin"){
        // Once a Super Admin selected a branch, every branch-scoped endpoint
        // must honor that verified JWT claim. Client-supplied branch_id values
        // cannot override it.
        if(invIsBranchScopedSuperAdmin($decodedToken)){
            $branchId = intval($decodedToken['data']['branch_id']);
            $tokenSalonId = intval($decodedToken['data']['salon_id']);
            return invValidateBranchOwnership($conn, $branchId, $tokenSalonId) ? $branchId : null;
        }

        if(empty($requestedBranchId)) return null;
        $branchId = intval($requestedBranchId);
        return invValidateBranchOwnership($conn, $branchId, $salonId) ? $branchId : null;
    }

    $tokenBranchId = intval($decodedToken['data']['branch_id'] ?? 0);
    return $tokenBranchId ?: null;
}

function invRequireBranchId($branchId){
    if(empty($branchId)){
        invResponse(400, [
            "status" => false,
            "message" => "Branch ID is required"
        ]);
    }
}

// Called after any stock decrease. Auto-creates a stock alert + reorder
// suggestion when a product falls at/below its low_stock_alert threshold,
// and auto-resolves any open alert once stock is healthy again.
function invCheckLowStock($conn, $productId){
    $productId = intval($productId);

    $result = mysqli_query($conn, "SELECT * FROM products WHERE id='$productId' LIMIT 1");
    if(!$result || mysqli_num_rows($result) === 0){
        return;
    }
    $product = mysqli_fetch_assoc($result);

    $threshold = floatval($product['low_stock_alert']);
    $currentStock = floatval($product['current_stock']);
    $salonId = (int)$product['salon_id'];
    $branchId = $product['branch_id'] ? (int)$product['branch_id'] : null;
    $branchSql = $branchId ? "'$branchId'" : "NULL";

    // Out-of-stock always triggers an alert, even if no threshold was configured.
    $isLow = $currentStock <= 0 || ($threshold > 0 && $currentStock <= $threshold);

    if(!$isLow){
        // Stock is healthy (or was never low) - auto-resolve any open alert and stop.
        mysqli_query(
            $conn,
            "UPDATE stock_alerts SET status='RESOLVED', resolved_at=NOW() WHERE product_id='$productId' AND status='OPEN'"
        );
        return;
    }

    {
        // Only open a new alert if one isn't already open for this product
        $existingAlert = mysqli_query(
            $conn,
            "SELECT id FROM stock_alerts WHERE product_id='$productId' AND status='OPEN' LIMIT 1"
        );

        if($existingAlert && mysqli_num_rows($existingAlert) === 0){
            mysqli_query(
                $conn,
                "INSERT INTO stock_alerts (salon_id, branch_id, product_id, current_stock, threshold, status)
                 VALUES ('$salonId', $branchSql, '$productId', '$currentStock', '$threshold', 'OPEN')"
            );
        }else{
            // keep the existing OPEN alert's stock snapshot current
            mysqli_query(
                $conn,
                "UPDATE stock_alerts SET current_stock='$currentStock' WHERE product_id='$productId' AND status='OPEN'"
            );
        }

        // Only open a new suggestion if there isn't already a pending/approved one
        $existingSuggestion = mysqli_query(
            $conn,
            "SELECT id FROM reorder_suggestions WHERE product_id='$productId' AND status IN ('PENDING','APPROVED') LIMIT 1"
        );

        if($existingSuggestion && mysqli_num_rows($existingSuggestion) === 0){
            $suggestedQuantity = max(($threshold * 2) - $currentStock, $threshold, 1);
            $vendorId = $product['vendor_id'] ? (int)$product['vendor_id'] : null;
            $vendorSql = $vendorId ? "'$vendorId'" : "NULL";

            mysqli_query(
                $conn,
                "INSERT INTO reorder_suggestions (salon_id, branch_id, product_id, vendor_id, suggested_quantity, status)
                 VALUES ('$salonId', $branchSql, '$productId', $vendorSql, '$suggestedQuantity', 'PENDING')"
            );
        }
    }
}

// Reconciles stock_alerts against the current state of every product in a
// salon. Needed because invCheckLowStock() only runs reactively (after a
// purchase/sale/manual movement) - a product that was already low/out of
// stock before this feature existed, or whose stock was set directly,
// would otherwise never get an alert row. Safe to call on every page load.
function invSyncStockAlerts($conn, $salonId){
    $salonId = intval($salonId);
    $result = mysqli_query($conn, "SELECT id FROM products WHERE salon_id='$salonId'");
    if(!$result) return;

    while($row = mysqli_fetch_assoc($result)){
        invCheckLowStock($conn, $row['id']);
    }
}

// Builds an invoice code like "TS26/2807/0913" from the salon's name and a
// timestamp: {2-letter salon initials}{YY}/{DD}{MM}/{HH}{MI}
// $dateTimeString should be a MySQL DATETIME string (e.g. from invoice_date);
// pass null to use the current moment.
function invInvoiceCode($salonName, $dateTimeString = null){
    $words = preg_split('/\s+/', trim((string)$salonName));
    $words = array_filter($words, fn($w) => $w !== '');
    $words = array_values($words);

    $initials = '';
    foreach($words as $w){
        $initials .= strtoupper(mb_substr($w, 0, 1));
        if(mb_strlen($initials) >= 2) break;
    }
    if(mb_strlen($initials) < 2){
        $source = $words[0] ?? 'SALON';
        $initials = strtoupper(mb_substr($source . 'XX', 0, 2));
    }

    $dt = $dateTimeString ? new DateTime($dateTimeString) : new DateTime();

    return $initials . $dt->format('y') . '/' . $dt->format('d') . $dt->format('m') . '/' . $dt->format('H') . $dt->format('i');
}

?>