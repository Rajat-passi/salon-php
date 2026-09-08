<?php

header("Content-Type: application/json");

include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");

$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);

$salonId = invSalonId($decodedToken, $_GET['salon_id'] ?? null);

$data = ["branches" => [], "staff" => [], "services" => [], "main_services" => []];

if($salonId !== null){
    $result = mysqli_query($conn, "SELECT id, name FROM branches WHERE salon_id='$salonId' AND status='active' ORDER BY name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["branches"][] = $row;
    }

    // Staff are owned by the selected salon in the current schema (the
    // staff table does not have a branch_id column). When a Super Admin or
    // Admin enters a branch, the JWT still carries the branch's salon_id,
    // so loading active staff by salon keeps the appointment staff panel
    // populated for that branch instead of returning an empty list.
    $result = mysqli_query($conn, "SELECT id, staff_name AS name, role FROM staff WHERE salon_id='" . (int)$salonId . "' AND (status='Active' OR status='active' OR status='1' OR status=1) ORDER BY staff_name ASC");
    if(!$result){
        // Keep the references endpoint valid even if a legacy database uses
        // a slightly different status convention; an SQL error should be
        // visible to the frontend instead of silently producing no staff.
        http_response_code(500);
        echo json_encode(["status" => false, "message" => "Could not load staff: " . mysqli_error($conn)]);
        exit;
    }
    while($row = mysqli_fetch_assoc($result)){
        $data["staff"][] = $row;
    }

    $result = mysqli_query($conn, "SELECT id, service_name AS name, price, duration, gst_percent, main_service_id FROM services WHERE salon_id='$salonId' AND status='active' ORDER BY service_name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["services"][] = $row;
    }

    $result = mysqli_query($conn, "SELECT id, service_name AS name FROM main_services WHERE salon_id='$salonId' ORDER BY service_name ASC");
    while($row = mysqli_fetch_assoc($result)){
        $data["main_services"][] = $row;
    }
}

echo json_encode(["status" => true, "data" => $data]);

?>
