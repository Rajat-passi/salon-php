<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("membership_helpers.php");
$decodedToken=verifyUserToken();
checkRole($decodedToken,["super_admin","admin","user","staff"]);
membership_ensure_table($conn);
$salonId=membership_salon_id($decodedToken,$_GET);
if($salonId<=0){http_response_code(400);echo json_encode(["status"=>false,"message"=>"Salon not selected"]);exit;}
$result=mysqli_query($conn,"SELECT * FROM memberships WHERE salon_id='".(int)$salonId."' ORDER BY id DESC");
$data=[]; if($result){while($r=mysqli_fetch_assoc($result))$data[]=$r;}
echo json_encode(["status"=>true,"data"=>$data]);
?>