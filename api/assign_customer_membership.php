<?php
header("Content-Type: application/json");
include("../config/database.php");
include("../middleware/verify_token.php");
include("../middleware/authorize.php");
include("membership_helpers.php");
$decodedToken=verifyUserToken();
checkRole($decodedToken,["super_admin","admin","user","staff"]);
$data=json_decode(file_get_contents("php://input"),true)?:[];
$salonId=membership_salon_id($decodedToken,$data); $customerId=(int)($data['customer_id']??0); $membershipId=(int)($data['membership_id']??0);
membership_ensure_table($conn); membership_ensure_customer_table($conn); membership_ensure_wallet_transaction_table($conn);
if($salonId<=0||$customerId<=0){http_response_code(400);echo json_encode(["status"=>false,"message"=>"Customer or salon is invalid"]);exit;}
$c=mysqli_query($conn,"SELECT id FROM customers WHERE id='$customerId' AND salon_id='".(int)$salonId."' LIMIT 1");
if(!$c||mysqli_num_rows($c)===0){http_response_code(404);echo json_encode(["status"=>false,"message"=>"Customer not found"]);exit;}
if($membershipId<=0){mysqli_query($conn,"UPDATE customer_memberships SET status='REMOVED',updated_at=NOW() WHERE customer_id='$customerId' AND salon_id='".(int)$salonId."' AND status='ACTIVE'");echo json_encode(["status"=>true,"message"=>"Membership removed from customer"]);exit;}
$r=mysqli_query($conn,"SELECT * FROM memberships WHERE id='$membershipId' AND salon_id='".(int)$salonId."' AND status=1 LIMIT 1");
if(!$r||mysqli_num_rows($r)===0){http_response_code(404);echo json_encode(["status"=>false,"message"=>"Membership plan not found or inactive"]);exit;}
$m=mysqli_fetch_assoc($r);
$duration=max(0,(int)$m['duration_days']); $expires="NULL";
if($duration>0){$days=$duration-1; $expires="DATE_ADD(NOW(), INTERVAL $days DAY)";}
mysqli_begin_transaction($conn);
mysqli_query($conn,"UPDATE customer_memberships SET status='REMOVED',updated_at=NOW() WHERE customer_id='$customerId' AND salon_id='".(int)$salonId."' AND status='ACTIVE'");
$name=mysqli_real_escape_string($conn,$m['name']); $type=mysqli_real_escape_string($conn,$m['discount_type']);
$sql="INSERT INTO customer_memberships(salon_id,customer_id,membership_id,membership_name,weekday_discount,weekend_discount,duration_days,amount,balance_amount,used_amount,max_discount,min_bill_amount,interval_days,discount_type,started_at,expires_at,status,initial_points,points_balance)
VALUES('".(int)$salonId."','$customerId','".(int)$m['id']."','$name','".(float)$m['weekday_discount']."','".(float)$m['weekend_discount']."','$duration','".(float)$m['amount']."','".(float)$m['amount']."','0','".(float)$m['max_discount']."','".(float)$m['min_bill_amount']."','".(int)$m['interval_days']."','$type',NOW(),$expires,'ACTIVE','".(float)$m['initial_points']."','".(float)$m['initial_points']."')";
if(!mysqli_query($conn,$sql)){mysqli_rollback($conn);http_response_code(500);echo json_encode(["status"=>false,"message"=>mysqli_error($conn)]);exit;}
mysqli_commit($conn);
echo json_encode(["status"=>true,"message"=>"Membership applied to customer","data"=>["id"=>mysqli_insert_id($conn),"membership_name"=>$m['name']]]);
?>
