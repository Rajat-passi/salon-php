<?php
header("Content-Type: application/json");

require_once("../config/database.php");
require_once("../middleware/verify_token.php");
require_once("../jwt/jwt_handler.php");

$decodedToken = verifyUserToken();
$role = $decodedToken['data']['role'] ?? '';
if($role !== 'super_admin') {
    http_response_code(403);
    echo json_encode(["status" => false, "message" => "Only super_admin can switch to global view"]);
    exit;
}

$userId = $decodedToken['data']['user_id'] ?? null;
$username = $decodedToken['data']['username'] ?? null;
$email = $decodedToken['data']['email'] ?? null;

$jwt = new JWTHandler();
$token = $jwt->generateAccessToken([
    "user_id" => $userId,
    "username" => $username,
    "email" => $email,
    "role" => "super_admin",
    "salon_id" => null
]);

echo json_encode([
    "status" => true,
    "message" => "Global view enabled",
    "token" => $token,
    "access_token_expiry" => (time() + $jwt->getAccessTokenExpiry()) * 1000
]);
?>
