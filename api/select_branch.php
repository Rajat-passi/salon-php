<?php

header("Content-Type: application/json");

include("../config/database.php");
require_once("../middleware/verify_token.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();

$input = file_get_contents("php://input");
$data = json_decode($input, true);

if(!isset($data['branch_id'])){
    http_response_code(400);
    echo json_encode(["status" => false, "message" => "branch_id is required"]);
    exit;
}

$requestedBranchId = intval($data['branch_id']);
$userId = $decodedToken['data']['user_id'] ?? null;
$username = $decodedToken['data']['username'] ?? null;
$role = $decodedToken['data']['role'] ?? '';
$tokenSalonId = $decodedToken['data']['salon_id'] ?? null;

// Super admin is global. It may enter this page with salon_id=NULL and
// select a branch from ANY salon. The selected branch's own salon_id becomes
// the working salon context in the new token. Normal users/admins remain
// locked to the salon stored in their verified token.
if($role === "super_admin"){
    $branchResult = mysqli_query($conn, "
        SELECT id, name, status, salon_id FROM branches
        WHERE id='$requestedBranchId'
        LIMIT 1
    ");
}else{
    if(empty($tokenSalonId)){
        http_response_code(400);
        echo json_encode(["status" => false, "message" => "No salon selected yet"]);
        exit;
    }

    $salonId = (int)$tokenSalonId;
    $branchResult = mysqli_query($conn, "
        SELECT id, name, status, salon_id FROM branches
        WHERE id='$requestedBranchId' AND salon_id='$salonId'
        LIMIT 1
    ");
}

if(!$branchResult || mysqli_num_rows($branchResult) === 0){
    http_response_code(404);
    echo json_encode(["status" => false, "message" => "Branch not found for this salon"]);
    exit;
}

$branch = mysqli_fetch_assoc($branchResult);

if($role === "super_admin"){
    $salonId = (int)$branch['salon_id'];
    if($salonId <= 0){
        http_response_code(500);
        echo json_encode(["status" => false, "message" => "Selected branch has no valid salon"]);
        exit;
    }
}

// See the identical comment in get_branches.php - branches.status's exact
// convention isn't confirmed anywhere in this codebase, so both forms are
// accepted here rather than risking every branch being silently rejected
// as "not active" if the real schema uses the other convention.
$statusValue = strtolower((string)$branch['status']);
if($statusValue !== 'active' && $statusValue !== '1'){
    http_response_code(403);
    echo json_encode(["status" => false, "message" => "This branch is not active"]);
    exit;
}

// (If per-user branch assignment is ever added - e.g. a users.branch_id or
// a user_branches join table - the "user is allowed to access this branch"
// check belongs here, in addition to the salon-ownership check above.)

if(!class_exists("JWTHandler")){
    http_response_code(500);
    echo json_encode(["status" => false, "message" => "JWT class missing"]);
    exit;
}

$jwt = new JWTHandler();

$newToken = $jwt->generateToken([
    "user_id" => $userId,
    "username" => $username,
    "role" => $role,
    "salon_id" => $salonId,
    "branch_id" => (int)$branch['id'],
    "branch_scope" => "branch"
]);

echo json_encode([
    "status" => true,
    "message" => "Branch selected",
    "token" => $newToken,
    "access_token_expiry" => (time() + $jwt->getAccessTokenExpiry()) * 1000,
    "salon_id" => $salonId,
    "branch_id" => (int)$branch['id'],
    "branch_scope" => "branch",
    "branch_name" => $branch['name']
]);

?>
