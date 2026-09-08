<?php
/**
 * Token Refresh Endpoint
 * POST /api/refresh-token.php
 * 
 * Takes refresh token and returns new access token
 * Also updates UserSession in database
 */

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/../jwt/jwt_handler.php";
require_once __DIR__ . "/../middleware/refresh_session_store.php";
require_once __DIR__ . "/../config/cors.php";
require_once __DIR__ . "/inventory_helpers.php";

header('Content-Type: application/json');
sendCorsHeaders('POST, OPTIONS', 'Content-Type');

// Handle preflight
if($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit();
}

if($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode([
        "status" => false,
        "message" => "Method not allowed"
    ]);
    exit();
}

$refreshToken = $_COOKIE['refresh_token'] ?? '';

if (empty($refreshToken)) {

    http_response_code(401);

    echo json_encode([
        "status" => false,
        "message" => "Refresh cookie not found"
    ]);

    exit();
}

$jwtHandler = new JWTHandler();

// Verify refresh token
$tokenData = $jwtHandler->verifyRefreshToken($refreshToken);

if(!$tokenData) {
    http_response_code(401);
    echo json_encode([
        "status" => false,
        "message" => "Invalid or expired refresh token",
        "error_code" => "INVALID_REFRESH_TOKEN"
    ]);
    exit();
}

$userId = $tokenData['user_id'];

if(!refreshSessionIsActive($conn, $userId, $refreshToken)) {
    http_response_code(401);
    echo json_encode([
        "status" => false,
        "message" => "Refresh session has expired or was revoked",
        "error_code" => "REFRESH_SESSION_REVOKED"
    ]);
    exit();
}

// Fetch user from database
$query = "SELECT id, username, email, role, salon_id FROM users WHERE id='$userId' LIMIT 1";
$result = mysqli_query($conn, $query);

if(!$result || mysqli_num_rows($result) === 0) {
    http_response_code(401);
    echo json_encode([
        "status" => false,
        "message" => "User not found"
    ]);
    exit();
}

$user = mysqli_fetch_assoc($result);

// Preserve branch context across the refresh. branch_id isn't a column on
// users - it only ever exists as a JWT claim set at branch_select.html
// time - so it can't be re-fetched from the DB like the other fields
// above. The client sends its current branch_id as a hint; it's
// re-validated here (belongs to this user's salon, still active) using
// the same check select_branch.php itself uses, so a client can't use
// this to jump to a branch it has no legitimate claim to.
$requestBody = json_decode(file_get_contents("php://input"), true) ?: [];
$branchIdHint = !empty($requestBody['branch_id']) ? intval($requestBody['branch_id']) : null;

$branchIdForToken = null;
if($branchIdHint && invValidateBranchOwnership($conn, $branchIdHint, ($user['role'] === 'super_admin' ? null : $user['salon_id']))){
    $branchIdForToken = $branchIdHint;
}

// Generate new access token
$tokenPayload = [
    "user_id" => $user['id'],
    "username" => $user['username'],
    "email" => $user['email'],
    "role" => $user['role'],
    // Super admin remains global after token refresh.
    "salon_id" => ($user['role'] === 'super_admin' ? null : $user['salon_id'])
];
if($branchIdForToken !== null){
    $tokenPayload["branch_id"] = $branchIdForToken;
    // A Super Admin who is working inside a selected branch must remain
    // branch-scoped after access-token refresh.
    if($user['role'] === 'super_admin'){
        $tokenPayload["branch_scope"] = "branch";
        $branchResult = mysqli_query($conn, "SELECT salon_id FROM branches WHERE id='" . (int)$branchIdForToken . "' LIMIT 1");
        if($branchResult && mysqli_num_rows($branchResult) > 0){
            $branchRow = mysqli_fetch_assoc($branchResult);
            $tokenPayload["salon_id"] = (int)$branchRow['salon_id'];
        }
    }
}

$newAccessToken = $jwtHandler->generateAccessToken($tokenPayload);

$newRefreshToken = $jwtHandler->generateRefreshToken($user['id']);

if(!rotateRefreshSession($conn, $user['id'], $refreshToken, $newRefreshToken)) {
    http_response_code(401);
    echo json_encode([
        "status" => false,
        "message" => "Refresh session could not be rotated",
        "error_code" => "REFRESH_SESSION_ROTATE_FAILED"
    ]);
    exit();
}

http_response_code(200);
$isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';

setcookie(
    "refresh_token",
    $newRefreshToken,
    [
        "expires"  => time() + (60 * 60 * 24 * 30),
        "path"     => "/",
        "secure"   => $isHttps,
        "httponly" => true,
        "samesite" => "Lax"
    ]
);

echo json_encode([
    "status" => true,
    "message" => "Token refreshed successfully",
    "data" => [
        "access_token" => $newAccessToken,
        "access_token_expiry" => time() + $jwtHandler->getAccessTokenExpiry(),
        // "access_token_expiry" => time() + 600,
        "token_type" => "Bearer",
        "expires_in" => $jwtHandler->getAccessTokenExpiry()
        // "expires_in" => 600
    ]
]);

?>
