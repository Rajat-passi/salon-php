<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("membership_helpers.php");
$decodedToken=verifyUserToken();
checkRole($decodedToken,["super_admin","admin","user","staff"]);
$salonId=membership_salon_id($decodedToken,$_GET); $customerId=(int)($_GET['customer_id']??0); $phone=trim((string)($_GET['phone']??''));
membership_ensure_table($conn); membership_ensure_customer_table($conn);
if($salonId<=0){http_response_code(400);echo json_encode(["status"=>false,"message"=>"Salon not selected"]);exit;}
if($customerId<=0 && $phone!==''){
  $p=mysqli_real_escape_string($conn,$phone); $r=mysqli_query($conn,"SELECT id FROM customers WHERE salon_id='".(int)$salonId."' AND phone='$p' LIMIT 1");
  if($r&&mysqli_num_rows($r)) $customerId=(int)mysqli_fetch_assoc($r)['id'];
}
if($customerId<=0){echo json_encode(["status"=>true,"customer_found"=>false,"data"=>null]);exit;}
$m=membership_get_active_customer($conn,$customerId,$salonId);
echo json_encode(["status"=>true,"customer_found"=>true,"data"=>$m]);
?>
