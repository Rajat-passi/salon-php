<?php

require_once __DIR__ . "/../config/app.php";

class JWTHandler {

    private $secret_key;
    private $refresh_secret_key;

    // ACCESS TOKEN - 1 hour (see $access_token_expiry below; this comment
    // previously said "10 minutes" but the actual configured value has
    // always been 3600 seconds)
    private $access_token_expiry = 3600;

    // REFRESH TOKEN - 30 days
    private $refresh_token_expiry = 2592000;

    public function __construct() {
        $this->secret_key = defined('JWT_ACCESS_SECRET')
            ? JWT_ACCESS_SECRET
            : 'change-this-access-secret';

        $this->refresh_secret_key = defined('JWT_REFRESH_SECRET')
            ? JWT_REFRESH_SECRET
            : 'change-this-refresh-secret';
    }

    // ============================================
    // GENERATE ACCESS TOKEN (1 hour - see $access_token_expiry above)
    // ============================================
    public function generateAccessToken($data) {
        $header = json_encode([
            "typ" => "JWT",
            "alg" => "HS256",
            "token_type" => "access"
        ]);

        $payload = json_encode([
            "data" => $data,
            "exp" => time() + $this->access_token_expiry,
            "iat" => time(),
            "type" => "access"
        ]);

        $base64UrlHeader = $this->base64UrlEncode($header);
        $base64UrlPayload = $this->base64UrlEncode($payload);

        $signature = hash_hmac(
            'sha256',
            $base64UrlHeader . "." . $base64UrlPayload,
            $this->secret_key,
            true
        );

        $base64UrlSignature = $this->base64UrlEncode($signature);

        $token = $base64UrlHeader . "." .
                 $base64UrlPayload . "." .
                 $base64UrlSignature;

        return $token;
    }

    // ============================================
    // GENERATE REFRESH TOKEN (30 days)
    // ============================================
    public function generateRefreshToken($userId) {
        $header = json_encode([
            "typ" => "JWT",
            "alg" => "HS256",
            "token_type" => "refresh"
        ]);

        $payload = json_encode([
            "user_id" => $userId,
            "exp" => time() + $this->refresh_token_expiry,
            "iat" => time(),
            "type" => "refresh",
            "jti" => bin2hex(random_bytes(16))
        ]);

        $base64UrlHeader = $this->base64UrlEncode($header);
        $base64UrlPayload = $this->base64UrlEncode($payload);

        $signature = hash_hmac(
            'sha256',
            $base64UrlHeader . "." . $base64UrlPayload,
            $this->refresh_secret_key,
            true
        );

        $base64UrlSignature = $this->base64UrlEncode($signature);

        $token = $base64UrlHeader . "." .
                 $base64UrlPayload . "." .
                 $base64UrlSignature;

        return $token;
    }

    // ============================================
    // GENERATE BOTH TOKENS (for login)
    // ============================================
    public function generateTokenPair(array $data)
{
    return [
        "access_token"         => $this->generateAccessToken($data),
        "refresh_token"        => $this->generateRefreshToken($data['user_id']),
        "access_token_expiry"  => time() + $this->access_token_expiry,
        "refresh_token_expiry" => time() + $this->refresh_token_expiry
    ];
}

    // ============================================
    // VERIFY ACCESS TOKEN
    // ============================================
    public function verifyAccessToken($token) {
        $tokenParts = explode('.', $token);

        if(count($tokenParts) != 3) {
            return false;
        }

        $header = $tokenParts[0];
        $payload = $tokenParts[1];
        $signature = $tokenParts[2];

        $validSignature = $this->base64UrlEncode(
            hash_hmac(
                'sha256',
                $header . "." . $payload,
                $this->secret_key,
                true
            )
        );

        if($signature !== $validSignature) {
            return false;
        }

        $payloadData = json_decode(
            base64_decode($payload),
            true
        );

        if(!isset($payloadData['type']) || $payloadData['type'] !== 'access') {
            return false;
        }

        if($payloadData['exp'] < time()) {
            return false;
        }

        return $payloadData;
    }

    // ============================================
    // VERIFY REFRESH TOKEN
    // ============================================
    public function verifyRefreshToken($token) {
        $tokenParts = explode('.', $token);

        if(count($tokenParts) != 3) {
            return false;
        }

        $header = $tokenParts[0];
        $payload = $tokenParts[1];
        $signature = $tokenParts[2];

        $validSignature = $this->base64UrlEncode(
            hash_hmac(
                'sha256',
                $header . "." . $payload,
                $this->refresh_secret_key,
                true
            )
        );

        if($signature !== $validSignature) {
            return false;
        }

        $payloadData = json_decode(
            base64_decode($payload),
            true
        );

        if(!isset($payloadData['type']) || $payloadData['type'] !== 'refresh') {
            return false;
        }

        if($payloadData['exp'] < time()) {
            return false;
        }

        return $payloadData;
    }

    // ============================================
    // DECODE TOKEN WITHOUT VERIFICATION
    // ============================================
    public function decodeToken($token) {
        $tokenParts = explode('.', $token);

        if(count($tokenParts) != 3) {
            return false;
        }

        $payload = $tokenParts[1];

        return json_decode(
            base64_decode($payload),
            true
        );
    }

    // ============================================
    // CHECK IF TOKEN IS EXPIRING SOON (within 1 min)
    // ============================================
    public function isTokenExpiringSoon($token) {
        $payloadData = $this->decodeToken($token);

        if(!$payloadData) {
            return true;
        }

        $expiryTime = $payloadData['exp'];
        $currentTime = time();
        $timeRemaining = $expiryTime - $currentTime;

        // If less than 1 minute remaining
        return $timeRemaining < 60;
    }

    // ============================================
    // LEGACY SUPPORT - generateToken (for backward compatibility)
    // ============================================
    public function generateToken($data) {
        return $this->generateAccessToken($data);
    }

    // ============================================
    // LEGACY SUPPORT - verifyToken (for backward compatibility)
    // ============================================
    public function verifyToken($token) {
        return $this->verifyAccessToken($token);
    }

    private function base64UrlEncode($text) {
        return str_replace(
            ['+', '/', '='],
            ['-', '_', ''],
            base64_encode($text)
        );
    }

    // --------------------------------------
    public function getAccessTokenExpiry()
{
    return $this->access_token_expiry;
}

public function getRefreshTokenExpiry()
{
    return $this->refresh_token_expiry;
}
    // --------------------------------------
}
