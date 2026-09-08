<?php
/**
 * Logout Endpoint
 * POST /api/logout.php
 * 
 * Clears user session and invalidates tokens
 */

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/../middleware/token_manager.php";
require_once __DIR__ . "/../middleware/refresh_session_store.php";
require_once __DIR__ . "/../config/cors.php";

header('Content-Type: application/json');
sendCorsHeaders('POST, OPTIONS', 'Content-Type, Authorization');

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

$user = verifyAndRefreshToken();
$userId = $user['user_id'] ?? null;
$refreshToken = $_COOKIE['refresh_token'] ?? '';

if(!$userId && $refreshToken !== '') {
    $jwtHandler = new JWTHandler();
    $refreshData = $jwtHandler->verifyRefreshToken($refreshToken);
    if($refreshData && isset($refreshData['user_id'])) {
        $userId = $refreshData['user_id'];
    }
}

if($userId) {
    revokeRefreshSession($conn, $userId, $refreshToken);
} elseif($refreshToken !== '') {
    revokeRefreshSession($conn, null, $refreshToken);
}

// Clear cookies
$isHttps = !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off';

// Legacy cookies
setcookie("token", "", time() - 3600, "/");
setcookie("access_token", "", time() - 3600, "/");

// Delete HttpOnly Refresh Cookie
setcookie(
    "refresh_token",
    "",
    [
        "expires"  => time() - 3600,
        "path"     => "/",
        "secure"   => $isHttps,
        "httponly" => true,
        "samesite" => "Lax"
    ]
);

// End PHP session if one is available. Logout must still succeed if the
// local session store is not writable in a CLI/dev environment.
if(session_status() === PHP_SESSION_NONE) {
    @session_start();
}

if(session_status() === PHP_SESSION_ACTIVE) {
    $_SESSION = [];
    @session_destroy();
}

http_response_code(200);
echo json_encode([
    "status" => true,
    "message" => "Logged out successfully"
]);

?>
