<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("inventory_helpers.php");
include("job_cart_helpers.php");
$decodedToken = verifyUserToken();
checkRole($decodedToken, ["super_admin", "admin", "user", "staff"]);
$data = invReadJson();
$salonId = invSalonId($decodedToken, $data['salon_id'] ?? null);
$jobCartId = invRequestId($data, ["job_cart_id"]);
$itemId = (int)($data['item_id'] ?? 0);
$serviceId = (int)($data['service_id'] ?? 0);
$qty = max(1, (int)($data['qty'] ?? 1));
$gst = max(0, (float)($data['gst_percent'] ?? 0));
$staffId = !empty($data['staff_id']) ? (int)$data['staff_id'] : null;
$commissionPercent = 0.0;
if (!$itemId || !$serviceId) invResponse(400, ["status"=>false,"message"=>"Service line and service are required"]);

$cartSql="SELECT * FROM job_carts WHERE id='$jobCartId'";
$branchId=invBranchId($decodedToken,$conn,$salonId,$data['branch_id'] ?? null);
if($salonId!==null) $cartSql.=" AND salon_id='$salonId'";
if($branchId!==null) $cartSql.=" AND branch_id='$branchId'";
$r=mysqli_query($conn,$cartSql);
if(!$r || mysqli_num_rows($r)===0) invResponse(404,["status"=>false,"message"=>"Job cart not found"]);
$cart=mysqli_fetch_assoc($r);
if($cart['status']!=='ACTIVE') invResponse(409,["status"=>false,"message"=>"Only active job carts can be edited"]);

$ir=mysqli_query($conn,"SELECT * FROM job_cart_services WHERE id='$itemId' AND job_cart_id='$jobCartId' LIMIT 1");
if(!$ir || mysqli_num_rows($ir)===0) invResponse(404,["status"=>false,"message"=>"Service line not found"]);
$existing=mysqli_fetch_assoc($ir);
$isPackageRow = !empty($existing['package_id']);

$sr=mysqli_query($conn,"SELECT id,service_name,price,duration,main_service_id,gst_percent FROM services WHERE id='$serviceId' AND salon_id='$salonId' AND status='active' LIMIT 1");
if(!$sr || mysqli_num_rows($sr)===0) invResponse(400,["status"=>false,"message"=>"Service is unavailable"]);
$svc=mysqli_fetch_assoc($sr);
$price=array_key_exists('price',$data) ? max(0,(float)$data['price']) : (float)$svc['price'];
// Package rows are immutable for Price and GST after the job is created.
// Always restore the original customer-package snapshot, even if a client
// sends modified price/gst values directly to this endpoint.
if($isPackageRow) {
  $pid=(int)$existing['package_id'];
  $pr=mysqli_query($conn,"SELECT price,gst_percent FROM customer_package_services WHERE customer_package_id='$pid' AND service_id='$serviceId' LIMIT 1");
  if($pr && mysqli_num_rows($pr)>0){
    $ps=mysqli_fetch_assoc($pr);
    $price=(float)$ps['price'];
    $gst=(float)$ps['gst_percent'];
  } else {
    $price=(float)$existing['price'];
    $gst=(float)($existing['gst_percent'] ?? 0);
  }
}
if($staffId){
  $st=mysqli_query($conn,"SELECT id, commission_percent FROM staff WHERE id='$staffId' AND salon_id='$salonId' AND status='Active' LIMIT 1");
  if(!$st || mysqli_num_rows($st)===0) $staffId=null; else { $stRow=mysqli_fetch_assoc($st); $commissionPercent=min(100,max(0,(float)($stRow['commission_percent']??0))); }
}
$name=invEscape($conn,$svc['service_name']);
$duration=invEscape($conn,$svc['duration']);
$staffValue=$staffId ? "'$staffId'" : "NULL";
$updated=false;
if(jcEnsureSchema($conn)){
 $updated=mysqli_query($conn,"UPDATE job_cart_services SET service_id='$serviceId',service_name='$name',price='$price',duration='$duration',qty='$qty',staff_id=$staffValue,gst_percent='$gst',commission_percent='$commissionPercent' WHERE id='$itemId' AND job_cart_id='$jobCartId'");
}
if(!$updated){
 $updated=mysqli_query($conn,"UPDATE job_cart_services SET service_id='$serviceId',service_name='$name',price='$price',duration='$duration' WHERE id='$itemId' AND job_cart_id='$jobCartId'");
}
if(!$updated) invResponse(500,["status"=>false,"message"=>"Could not update service line"]);
jcRecalculate($conn,$jobCartId);
echo json_encode(["status"=>true,"message"=>"Service line updated"]);
?>
