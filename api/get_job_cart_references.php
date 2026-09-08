<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$role = $decodedToken['data']['role'] ?? '';
$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$data = [
    "salons" => [],
    "branches" => [],
    "staff" => [],
    "services" => [],
    "main_services" => []
];

if($role === "super_admin"){
    $result = mysqli_query($conn, "SELECT id, salon_name AS name FROM salons ORDER BY salon_name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["salons"][] = $row;
    }
}

if($salonId !== null){
    $result = mysqli_query($conn, "SELECT id, name FROM branches WHERE salon_id='$salonId' AND status='active' ORDER BY name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["branches"][] = $row;
    }

    $result = mysqli_query($conn, "SELECT id, staff_name AS name, role AS job_role, commission_percent FROM staff WHERE salon_id='$salonId' AND status='Active' ORDER BY staff_name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["staff"][] = $row;
    }

    $result = mysqli_query($conn, "SELECT id, service_name AS name, price, duration, gst_percent, main_service_id FROM services WHERE salon_id='$salonId' AND status='active' ORDER BY service_name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["services"][] = $row;
    }

    $result = mysqli_query($conn, "SELECT id, service_name AS name FROM main_services WHERE salon_id='$salonId' ORDER BY service_name ASC");
    if($result){
        while($row = mysqli_fetch_assoc($result)){
            $data["main_services"][] = $row;
        }
    }
}

echo json_encode([
    "status" => true,
    "data" => $data
]);

?>
