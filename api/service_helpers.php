<?php

function respondJson($status, $message, $code = 200, $extra = [])
{
    http_response_code($code);
    echo json_encode(array_merge([
        "status" => $status,
        "message" => $message
    ], $extra));
    exit;
}

function readJsonBody()
{
    $data = json_decode(file_get_contents("php://input"), true);

    if(!is_array($data)){
        respondJson(false, "Invalid request payload", 400);
    }

    return $data;
}

function requestSalonId($source)
{
    $salonId = intval($source["salon_id"] ?? 0);

    if($salonId <= 0){
        respondJson(false, "Salon ID missing", 400);
    }

    return $salonId;
}

function ensureSalonAccess($decodedToken, $salonId)
{
    $role = $decodedToken["data"]["role"] ?? "";
    $tokenSalonId = intval($decodedToken["data"]["salon_id"] ?? 0);

    if($role !== "super_admin" && $tokenSalonId !== $salonId){
        respondJson(false, "Access Denied for this salon", 403);
    }
}

function validStatus($status)
{
    return in_array($status, ["Active", "Inactive"], true) ? $status : "Active";
}

function requirePositiveId($value, $message)
{
    $id = intval($value ?? 0);

    if($id <= 0){
        respondJson(false, $message, 400);
    }

    return $id;
}

function ensureMainServiceInSalon($conn, $mainServiceId, $salonId)
{
    $result = mysqli_query(
        $conn,
        "SELECT id FROM main_services
         WHERE id='$mainServiceId'
         AND salon_id='$salonId'
         LIMIT 1"
    );

    if(!$result){
        respondJson(false, mysqli_error($conn), 500);
    }

    if(mysqli_num_rows($result) === 0){
        respondJson(false, "Main Service not found for this salon", 404);
    }
}

function ensureServiceInSalon($conn, $serviceId, $salonId)
{
    $result = mysqli_query(
        $conn,
        "SELECT id FROM services
         WHERE id='$serviceId'
         AND salon_id='$salonId'
         LIMIT 1"
    );

    if(!$result){
        respondJson(false, mysqli_error($conn), 500);
    }

    if(mysqli_num_rows($result) === 0){
        respondJson(false, "Service not found for this salon", 404);
    }
}

?>

