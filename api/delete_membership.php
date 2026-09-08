<?php
header("Content-Type: application/json");
include("../config/database.php"); include("../middleware/verify_token.php"); include("../middleware/authorize.php"); include("membership_helpers.php");
$decodedToken=verifyUserToken(); checkRole($decodedToken,["super_admin","admin"]); $data=json_decode(file_get_contents("php://input"),true)?:[]; membership_ensure_table($conn);
$id=(int)($data['id']??0); $salonId=membership_salon_id($decodedToken,$data); if($id<=0||$salonId<=0){http_response_code(400);echo json_encode(["status"=>false,"message"=>"Invalid membership or salon"]);exit;}
if(!mysqli_query($conn,"DELETE FROM memberships WHERE id=$id AND salon_id=".(int)$salonId)){http_response_code(500);echo json_encode(["status"=>false,"message"=>mysqli_error($conn)]);exit;} echo json_encode(["status"=>true,"message"=>"Membership deleted"]);
?>