<?php

function refreshSessionTableExists($conn) {
    static $exists = null;

    if($exists !== null) {
        return $exists;
    }

    $result = mysqli_query($conn, "SHOW TABLES LIKE 'user_sessions'");
    $exists = $result && mysqli_num_rows($result) > 0;

    return $exists;
}

function refreshSessionTokenHash($refreshToken) {
    return hash('sha256', $refreshToken);
}

function rememberRefreshSession($conn, $userId, $refreshToken) {
    if(!refreshSessionTableExists($conn)) {
        return false;
    }

    $userIdEsc = mysqli_real_escape_string($conn, (string) $userId);
    $hashEsc = mysqli_real_escape_string($conn, refreshSessionTokenHash($refreshToken));
    $ipEsc = mysqli_real_escape_string($conn, $_SERVER['REMOTE_ADDR'] ?? '');
    $userAgent = substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 255);
    $userAgentEsc = mysqli_real_escape_string($conn, $userAgent);

    $query = "
        INSERT INTO user_sessions
        (user_id, refresh_token_hash, ip_address, user_agent, created_at, updated_at)
        VALUES
        ('$userIdEsc', '$hashEsc', '$ipEsc', '$userAgentEsc', NOW(), NOW())
    ";

    if(!mysqli_query($conn, $query)) {
        error_log('Refresh session insert failed: ' . mysqli_error($conn));
        return false;
    }

    return true;
}

function refreshSessionIsActive($conn, $userId, $refreshToken) {
    if(!refreshSessionTableExists($conn)) {
        return true;
    }

    $userIdEsc = mysqli_real_escape_string($conn, (string) $userId);
    $hashEsc = mysqli_real_escape_string($conn, refreshSessionTokenHash($refreshToken));

    $query = "
        SELECT id
        FROM user_sessions
        WHERE user_id='$userIdEsc'
        AND refresh_token_hash='$hashEsc'
        AND revoked_at IS NULL
        LIMIT 1
    ";

    $result = mysqli_query($conn, $query);

    return $result && mysqli_num_rows($result) > 0;
}

function rotateRefreshSession($conn, $userId, $oldRefreshToken, $newRefreshToken) {
    if(!refreshSessionTableExists($conn)) {
        return true;
    }

    $userIdEsc = mysqli_real_escape_string($conn, (string) $userId);
    $oldHashEsc = mysqli_real_escape_string($conn, refreshSessionTokenHash($oldRefreshToken));
    $newHashEsc = mysqli_real_escape_string($conn, refreshSessionTokenHash($newRefreshToken));

    $query = "
        UPDATE user_sessions
        SET refresh_token_hash='$newHashEsc',
            updated_at=NOW()
        WHERE user_id='$userIdEsc'
        AND refresh_token_hash='$oldHashEsc'
        AND revoked_at IS NULL
        LIMIT 1
    ";

    if(!mysqli_query($conn, $query)) {
        error_log('Refresh session rotate failed: ' . mysqli_error($conn));
        return false;
    }

    return mysqli_affected_rows($conn) > 0;
}

function revokeRefreshSession($conn, $userId = null, $refreshToken = '') {
    if(!refreshSessionTableExists($conn)) {
        return false;
    }

    $conditions = ["revoked_at IS NULL"];

    if($userId !== null && $userId !== '') {
        $userIdEsc = mysqli_real_escape_string($conn, (string) $userId);
        $conditions[] = "user_id='$userIdEsc'";
    }

    if($refreshToken !== '') {
        $hashEsc = mysqli_real_escape_string($conn, refreshSessionTokenHash($refreshToken));
        $conditions[] = "refresh_token_hash='$hashEsc'";
    }

    if(count($conditions) === 1) {
        return false;
    }

    $query = "
        UPDATE user_sessions
        SET revoked_at=NOW(),
            updated_at=NOW()
        WHERE " . implode(' AND ', $conditions);

    if(!mysqli_query($conn, $query)) {
        error_log('Refresh session revoke failed: ' . mysqli_error($conn));
        return false;
    }

    return true;
}

