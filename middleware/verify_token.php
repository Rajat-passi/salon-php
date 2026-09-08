<?php

// include("../jwt/jwt_handler.php");

require_once("../jwt/jwt_handler.php");

function verifyUserToken() {

    $jwt = new JWTHandler();

    $headers = function_exists('getallheaders') ? getallheaders() : [];

    $authHeader = $headers['Authorization']
        ?? $headers['authorization']
        ?? $_SERVER['HTTP_AUTHORIZATION']
        ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION']
        ?? '';

    // Fallback for hosting environments (e.g. InfinityFree) that may strip
    // Authorization headers before PHP receives them.
    if(!$authHeader && !empty($_COOKIE['access_token'])){
        $authHeader = 'Bearer ' . $_COOKIE['access_token'];
    }

    if(!$authHeader){
        http_response_code(401);
        echo json_encode(["message"=>"Token missing"]);
        exit;
    }

    $token = str_replace("Bearer ", "", $authHeader);

    $decoded = $jwt->verifyToken($token);

    if(!$decoded){
        http_response_code(401);
        echo json_encode(["message"=>"Invalid token"]);
        exit;
    }

    // 🔥 FORCE ARRAY FORMAT (VERY IMPORTANT FIX)
    return json_decode(json_encode($decoded), true);
}
