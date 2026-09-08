<?php
/**
 * Token Manager Middleware
 * Handles token verification and automatic refresh
 * 
 * Usage:
 * require_once __DIR__ . "/../middleware/token_manager.php";
 * $user = verifyAndRefreshToken();
 * if(!$user) {
 *     // Token is invalid or expired
 *     http_response_code(401);
 *     exit();
 * }
 */

require_once __DIR__ . "/../jwt/jwt_handler.php";

function getTokenFromRequest() {
    $headers = function_exists('getallheaders') ? getallheaders() : [];
    
    // Check Authorization header
    $authHeader = $headers['Authorization']
        ?? $headers['authorization']
        ?? $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? '';

    if($authHeader !== '') {
        if(preg_match('/Bearer\s+(.+)/i', $authHeader, $matches)) {
            return trim($matches[1]);
        }
    }
    
    
    
    return null;
}

function verifyAndRefreshToken() {

    $token = getTokenFromRequest();

    if (!$token) {
        return false;
    }

    $jwtHandler = new JWTHandler();

    $tokenData = $jwtHandler->verifyAccessToken($token);

    if ($tokenData === false) {
        return false;
    }

    return $tokenData['data'];
}

function decodeToken() {
    $token = getTokenFromRequest();
    
    if(!$token) {
        return false;
    }
    
    $jwtHandler = new JWTHandler();
    $tokenData = $jwtHandler->decodeToken($token);
    
    return $tokenData ?: false;
}

function requireAuth($requiredRole = null) {
    $user = verifyAndRefreshToken();
    
    if(!$user) {
        http_response_code(401);
        echo json_encode([
    "status" => false,
    "message" => "Unauthorized",
    "error_code" => "ACCESS_TOKEN_INVALID"
]);
        exit();
    }
    
    if($requiredRole && (!isset($user['role']) || $user['role'] !== $requiredRole)) {
        http_response_code(403);
        echo json_encode([
            "status" => false,
            "message" => "Forbidden"
        ]);
        exit();
    }
    
    return $user;
}
