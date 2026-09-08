<?php

/**
 * Create a dedicated salon for a newly registered standalone account.
 *
 * The salons table in this project uses `salon_name` as the salon label and
 * an auto-increment `id` as the salon_id referenced by users.salon_id.
 *
 * Returns the newly generated salon_id on success, or false on failure.
 */
function createSalonForAccount(mysqli $conn, string $username, ?string $salonName = null)
{
    $name = trim($salonName ?? $username);

    if($name === ''){
        $name = 'New Salon';
    }

    $stmt = mysqli_prepare($conn, "INSERT INTO salons (salon_name) VALUES (?)");

    if(!$stmt){
        return false;
    }

    mysqli_stmt_bind_param($stmt, "s", $name);

    if(!mysqli_stmt_execute($stmt)){
        mysqli_stmt_close($stmt);
        return false;
    }

    $salonId = mysqli_insert_id($conn);
    mysqli_stmt_close($stmt);

    return $salonId > 0 ? (int)$salonId : false;
}
